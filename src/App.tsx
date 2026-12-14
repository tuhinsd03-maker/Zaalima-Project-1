import { useEffect, useState } from 'react'
import './App.css'
import WorkflowCanvas from './features/workflow/components/WorkflowCanvas'
import type { WorkflowDocument } from './features/workflow/components/WorkflowCanvas'
import ExecutionStream from './features/workflow/components/ExecutionStream'
import AdminPanel from './features/workflow/components/AdminPanel'
import { apiUrl } from './lib/api'

type ApiWorkflow = WorkflowDocument
type ApiExecution = { _id: string; workflowId: string; status: string; createdAt?: string }

function App() {
  const [apiKeyDraft, setApiKeyDraft] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [streamStatus, setStreamStatus] = useState<'idle' | 'connecting' | 'connected' | 'disconnected'>('idle')
  const [selectedWorkflow, setSelectedWorkflow] = useState<WorkflowDocument | null>(null)
  const [workflows, setWorkflows] = useState<ApiWorkflow[]>([])
  const [executions, setExecutions] = useState<ApiExecution[]>([])
  const [loadError, setLoadError] = useState('')
  const [refreshVersion, setRefreshVersion] = useState(0)

  useEffect(() => {
    if (!apiKey) return
    let cancelled = false
    const loadTenantData = async () => {
      try {
        const headers = { 'x-api-key': apiKey }
        const [workflowResponse, executionResponse] = await Promise.all([
          fetch(apiUrl('/api/workflows'), { headers }),
          fetch(apiUrl('/api/executions'), { headers }),
        ])
        const [workflowData, executionData] = await Promise.all([
          workflowResponse.json(),
          executionResponse.json(),
        ])
        if (!workflowResponse.ok || !executionResponse.ok) {
          throw new Error(workflowData.message || executionData.message || 'Could not load tenant data.')
        }
        if (cancelled) return
        setWorkflows(workflowData.workflows || [])
        setExecutions(executionData.executions || [])
        setLoadError('')
      } catch (cause) {
        if (!cancelled) setLoadError(cause instanceof Error ? cause.message : 'Could not load tenant data.')
      }
    }
    void loadTenantData()
    return () => { cancelled = true }
  }, [apiKey, refreshVersion])

  const refreshTenantData = () => setRefreshVersion(version => version + 1)
  const completedCount = executions.filter(execution => execution.status === 'completed').length
  const failedCount = executions.filter(execution => ['failed', 'rolled_back'].includes(execution.status)).length

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-icon">Z</div>
          <span>Zaalima<span className="brand-light">Flow</span></span>
        </div>
        <p className="menu-label">MAIN MENU</p>
        <nav className="navigation">
          <a className="nav-item active" href="#dashboard"><i className="bi bi-grid-1x2" /> Dashboard</a>
          <a className="nav-item" href="#workflows"><i className="bi bi-diagram-3" /> Workflows</a>
          <a className="nav-item" href="#executions"><i className="bi bi-clock-history" /> Executions</a>
          <a className="nav-item" href="#monitoring"><i className="bi bi-bar-chart" /> Monitoring</a>
        </nav>
        <div className="sidebar-bottom">
          <div className="user-avatar">RK</div>
          <div><strong>Ramakrishna</strong><small>Frontend</small></div>
        </div>
      </aside>

      <main className="main-content" id="dashboard">
        <header className="topbar">
          <div>
            <h2>Dashboard</h2>
            <p>{apiKey ? 'Live data for the connected tenant.' : 'Connect a tenant API key to load live workflows and executions.'}</p>
          </div>
          <button className="create-button" onClick={() => document.getElementById('workflow-builder')?.scrollIntoView({ behavior: 'smooth' })}>
            + Create Workflow
          </button>
        </header>

        <section className="workflow-section" aria-label="Tenant connection">
          <form onSubmit={event => {
            event.preventDefault()
            const nextKey = apiKeyDraft.trim()
            if (nextKey !== apiKey) {
              setSelectedWorkflow(null)
              setWorkflows([])
              setExecutions([])
            }
            setLoadError('')
            setApiKey(nextKey)
          }} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <input type="password" autoComplete="off" aria-label="Tenant API key"
              placeholder="Tenant API key (kept in memory)" value={apiKeyDraft}
              onChange={event => setApiKeyDraft(event.target.value)} style={{ flex: '1 1 320px', padding: 10 }} />
            <button className="create-button" type="submit">Connect</button>
            {apiKey && <button className="view-button" type="button" onClick={() => {
              setApiKey('')
              setSelectedWorkflow(null)
              setApiKeyDraft('')
              setWorkflows([])
              setExecutions([])
              setLoadError('')
            }}>Disconnect</button>}
          </form>
          {loadError && <p role="alert" style={{ marginBottom: 0 }}>{loadError}</p>}
        </section>

        <section className="stats-grid">
          <div className="stat-card"><span className="stat-icon purple"><i className="bi bi-diagram-3" /></span><p>Total Workflows</p><h2>{workflows.length}</h2><small>Connected tenant</small></div>
          <div className="stat-card"><span className="stat-icon blue"><i className="bi bi-activity" /></span><p>Total Executions</p><h2>{executions.length}</h2><small>Connected tenant</small></div>
          <div className="stat-card"><span className="stat-icon green"><i className="bi bi-check-circle" /></span><p>Successful</p><h2>{completedCount}</h2><small>Completed executions</small></div>
          <div className="stat-card"><span className="stat-icon red"><i className="bi bi-exclamation-triangle" /></span><p>Failed</p><h2>{failedCount}</h2><small>Failed or rolled back</small></div>
        </section>

        <section className="workflow-section" id="workflows">
          <div className="section-heading"><div><h3>Recent Workflows</h3><p>Loaded from the backend for this tenant</p></div><span>{workflows.length} total</span></div>
          <div className="workflow-list">
            {workflows.map(workflow => {
              const runCount = executions.filter(execution => execution.workflowId === workflow._id).length
              return <div className="workflow-row" key={workflow._id}>
                <div className="workflow-symbol"><i className="bi bi-diagram-3" /></div>
                <div className="workflow-info"><strong>{workflow.name}</strong><small>{workflow.description || 'No description'}</small></div>
                <button className="view-button" type="button" onClick={() => {
                  setSelectedWorkflow(workflow)
                  document.getElementById('workflow-builder')?.scrollIntoView({ behavior: 'smooth' })
                }}>Edit</button>
                <span className="status success">Saved</span>
                <div className="run-count"><strong>{runCount}</strong><small>Executions</small></div>
              </div>
            })}
            {!workflows.length && <p>{apiKey ? 'No workflows saved for this tenant yet.' : 'Connect a tenant to see saved workflows.'}</p>}
          </div>
        </section>

        <section className="workflow-section" id="workflow-builder">
          <div className="section-heading"><div><h3>Workflow Builder</h3><p>{selectedWorkflow ? `Editing ${selectedWorkflow.name}` : 'Create, save, and run a workflow'}</p></div>
            {selectedWorkflow && <button className="view-button" type="button" onClick={() => setSelectedWorkflow(null)}>New workflow</button>}
          </div>
          <WorkflowCanvas key={selectedWorkflow?._id ?? 'new'} apiKey={apiKey} onDataChanged={refreshTenantData} workflowToEdit={selectedWorkflow} />
        </section>

        <ExecutionStream key={apiKey ? 'tenant-connected' : 'tenant-disconnected'} apiKey={apiKey}
          onDataChanged={refreshTenantData} onConnectionStatusChange={setStreamStatus} />

        <AdminPanel onTenantApiKey={key => {
          setSelectedWorkflow(null)
          setApiKeyDraft(key)
          setApiKey(key)
          setLoadError('')
        }} />

        <section className="bottom-section" id="monitoring">
          <div className="info-panel"><h3>Execution Activity</h3><p>Recent execution records loaded from the backend.</p>
            {executions.slice(0, 8).map(execution => <div className="system-status" key={execution._id}>
              <strong>{execution.workflowId}</strong><span>{execution.status}</span>
            </div>)}
            {!executions.length && <small>No executions loaded.</small>}
          </div>
          <div className="info-panel" id="executions"><h3>System Status</h3><p>Local service endpoints</p>
            <div className="system-status"><span className="online-dot" /><strong>Frontend</strong><span className="online-text">Online</span></div>
            <div className="system-status"><span className="online-dot" /><strong>Backend API</strong><span className={apiKey && !loadError ? 'online-text' : 'pending-text'}>{apiKey && !loadError ? 'Connected' : 'Waiting for tenant key'}</span></div>
            <div className="system-status"><span className={streamStatus === 'connected' ? 'online-dot' : 'pending-dot'} /><strong>WebSocket</strong>
              <span className={streamStatus === 'connected' ? 'online-text' : 'pending-text'}>
                {streamStatus === 'connected' ? 'Connected' : streamStatus === 'connecting' ? 'Connecting…' : streamStatus === 'disconnected' ? 'Disconnected' : 'Connect a tenant to start'}
              </span>
            </div>
          </div>
        </section>
        <footer>ZaalimaFlow · Distributed Workflow &amp; Saga Orchestration Engine</footer>
      </main>
    </div>
  )
}

export default App
