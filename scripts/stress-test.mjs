import { randomUUID } from 'node:crypto'

const baseUrl = (process.env.STRESS_TEST_BASE_URL || 'http://localhost:3000').replace(/\/$/, '')
const apiKey = process.env.STRESS_TEST_API_KEY
const workflowId = process.env.STRESS_TEST_WORKFLOW_ID
const workflowName = process.env.STRESS_TEST_WORKFLOW_NAME
const concurrency = Number(process.env.STRESS_TEST_CONCURRENCY || 1000)
const requestTimeoutMs = Number(process.env.STRESS_TEST_REQUEST_TIMEOUT_MS || 600_000)
const mode = process.env.STRESS_TEST_MODE || 'http'
const confirmation = 'I_ACKNOWLEDGE_1000_PERSISTED_TEST_EXECUTIONS'

if (process.env.STRESS_TEST_CONFIRM !== confirmation) {
  throw new Error(`Set STRESS_TEST_CONFIRM=${confirmation} only for an isolated test tenant; execution records are retained in MongoDB.`)
}
if (!apiKey || (!workflowId && !workflowName)) {
  throw new Error('Set STRESS_TEST_API_KEY and either STRESS_TEST_WORKFLOW_ID or STRESS_TEST_WORKFLOW_NAME for a dedicated test tenant/workflow.')
}
if (!Number.isSafeInteger(concurrency) || concurrency < 1000) {
  throw new Error('STRESS_TEST_CONCURRENCY must be an integer of at least 1000.')
}
if (!Number.isSafeInteger(requestTimeoutMs) || requestTimeoutMs < 1) {
  throw new Error('STRESS_TEST_REQUEST_TIMEOUT_MS must be a positive integer.')
}
if (!['http', 'events'].includes(mode)) throw new Error('STRESS_TEST_MODE must be http or events.')

const request = async (path, init = {}) => {
  const response = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: { 'x-api-key': apiKey, ...init.headers },
    signal: AbortSignal.timeout(requestTimeoutMs),
  })
  const body = await response.json().catch(() => ({}))
  return { response, body }
}

const health = await fetch(`${baseUrl}/healthz`, { signal: AbortSignal.timeout(5000) })
if (!health.ok) throw new Error(`Backend health check failed with HTTP ${health.status}.`)

const [workflowResult, usageResult] = await Promise.all([
  request('/api/workflows'),
  request('/api/executions/usage'),
])
if (!workflowResult.response.ok) throw new Error(`Workflow preflight failed with HTTP ${workflowResult.response.status}.`)
if (!usageResult.response.ok) throw new Error(`Quota preflight failed with HTTP ${usageResult.response.status}.`)

const tenantWorkflows = workflowResult.body.workflows || []
const matchingWorkflows = tenantWorkflows.filter(item =>
  workflowName ? item.name === workflowName : item._id === workflowId)
if (matchingWorkflows.length !== 1) {
  throw new Error(matchingWorkflows.length
    ? 'Workflow name matched more than one workflow; use STRESS_TEST_WORKFLOW_ID instead.'
    : `No matching workflow is visible to this tenant API key. Available workflows: ${tenantWorkflows.map(item => item.name).join(', ') || '(none)'}. Check the exact name and that the key belongs to the tenant that owns the workflow.`)
}
const workflow = matchingWorkflows[0]
const nodes = workflow.nodes || []
const edges = workflow.edges || []
const start = nodes.filter(node => node.data?.nodeType === 'start')
const end = nodes.filter(node => node.data?.nodeType === 'end')
const hasExternalAction = nodes.some(node => node.data?.webhook || node.data?.compensation ||
  (typeof node.data?.transformScript === 'string' && node.data.transformScript.trim()))
const passiveTypes = new Set(['start', 'task', 'email', 'end'])
const chainVisited = new Set()
let currentNodeId = start[0]?.id
while (currentNodeId && !chainVisited.has(currentNodeId)) {
  chainVisited.add(currentNodeId)
  if (currentNodeId === end[0]?.id) break
  const outgoing = edges.filter(edge => edge.source === currentNodeId)
  if (outgoing.length !== 1) break
  currentNodeId = outgoing[0].target
}
if (nodes.length < 2 || start.length !== 1 || end.length !== 1 || edges.length !== nodes.length - 1 ||
    nodes.some(node => !passiveTypes.has(node.data?.nodeType)) || hasExternalAction ||
    chainVisited.size !== nodes.length || currentNodeId !== end[0]?.id) {
  throw new Error('Stress workflow must be a dedicated linear Start-to-End graph using only passive nodes, with no conditions, scripts, webhooks, or compensation actions.')
}

const quotas = usageResult.body.quotas || {}
const executionsToday = usageResult.body.usage?.executionsToday || 0
if (quotas.maxConcurrentExecutions && quotas.maxConcurrentExecutions < concurrency) {
  throw new Error(`Test tenant concurrency quota (${quotas.maxConcurrentExecutions}) is below requested load (${concurrency}).`)
}
if (quotas.maxDailyExecutions && executionsToday + concurrency > quotas.maxDailyExecutions) {
  throw new Error(`Test tenant daily quota cannot fit this run (${executionsToday} used; ${quotas.maxDailyExecutions} limit).`)
}

const runId = randomUUID()
console.log(`Sending ${concurrency} concurrent ${mode === 'events' ? 'workflow events to workers' : 'executions'} to ${baseUrl}; records will remain in MongoDB. Run ID: ${runId}`)
const started = performance.now()
const results = await Promise.all(Array.from({ length: concurrency }, async () => {
  const requestStarted = performance.now()
  try {
    const path = mode === 'events' ? `/api/workflows/${workflow._id}/events` : '/api/executions'
    const input = mode === 'events' ? { stressTest: true, stressTestRunId: runId } : { stressTest: true, stressTestRunId: runId }
    const { response, body } = await request(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(mode === 'events' ? { input } : { workflowId: workflow._id, input }),
    })
    return { status: response.status, eventId: body.eventId, executionStatus: body.execution?.status,
      error: response.ok ? undefined : body.error || body.message, latencyMs: performance.now() - requestStarted }
  } catch (error) {
    return { status: 0, error: error instanceof Error ? error.message : 'Request failed', latencyMs: performance.now() - requestStarted }
  }
}))

const submissionElapsedMs = performance.now() - started
const accepted = results.filter(result => mode === 'events'
  ? result.status === 202 && result.eventId
  : result.status >= 200 && result.status < 300 && result.executionStatus === 'completed')
const rejected = results.filter(result => result.status === 429)
const failed = results.filter(result => !accepted.includes(result))
let observedExecutions = []
let elapsedMs = submissionElapsedMs

if (mode === 'events' && accepted.length) {
  const eventIds = new Set(accepted.map(result => result.eventId))
  const processingStarted = performance.now()
  const processingDeadline = Date.now() + Number(process.env.STRESS_TEST_PROCESSING_TIMEOUT_MS || 600_000)
  while (Date.now() < processingDeadline) {
    const { response, body } = await request('/api/executions')
    if (!response.ok) throw new Error(`Could not poll worker execution statuses (HTTP ${response.status}).`)
    observedExecutions = (body.executions || []).filter(execution => eventIds.has(String(execution.triggerEventId)))
    if (observedExecutions.length >= accepted.length) break
    await new Promise(resolve => setTimeout(resolve, 2000))
  }
  elapsedMs = submissionElapsedMs + performance.now() - processingStarted
}

const completed = mode === 'events'
  ? observedExecutions.filter(execution => execution.status === 'completed').length
  : accepted.length
const workerFailed = mode === 'events'
  ? observedExecutions.filter(execution => ['failed', 'rolled_back'].includes(execution.status)).length
  : 0
const pending = mode === 'events' ? Math.max(0, accepted.length - observedExecutions.length) : 0
const latencies = results.map(result => result.latencyMs).sort((a, b) => a - b)
const percentile = p => Math.round(latencies[Math.min(latencies.length - 1, Math.ceil(latencies.length * p) - 1)] || 0)

console.log(JSON.stringify({
  runId,
  mode,
  requested: concurrency,
  accepted: mode === 'events' ? accepted.length : undefined,
  completed,
  workerFailed,
  pending,
  rateLimited: rejected.length,
  submissionFailed: failed.length - rejected.length,
  submissionElapsedMs: Math.round(submissionElapsedMs),
  elapsedMs: Math.round(elapsedMs),
  completedThroughputPerSecond: Number((completed / (elapsedMs / 1000)).toFixed(2)),
  latencyMs: { p50: percentile(0.50), p95: percentile(0.95), max: Math.round(latencies.at(-1) || 0) },
  sampleFailures: failed.slice(0, 5).map(({ status, error }) => ({ status, error })),
}, null, 2))

if (accepted.length !== concurrency || completed !== concurrency || workerFailed > 0 || pending > 0) process.exitCode = 1
