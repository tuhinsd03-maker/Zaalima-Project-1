import { useEffect, useState } from 'react'
import { apiUrl, websocketBase } from '../../../lib/api'

type TraceEvent = {
  type?: string
  eventType?: string
  status?: string
  timestamp?: string
  data?: Record<string, unknown>
  eventId?: string
}

type TenantUsage = {
  day: string
  quotas: Record<string, number>
  usage: { executionsToday: number; activeExecutions: number; workflows: number }
}

type DeadLetter = {
  _id: string
  workflowId: string
  executionId: string
  nodeId: string
  failureType: string
  attempts: number
  lastError: string
  status: string
  createdAt: string
}

type StreamStatus = 'idle' | 'connecting' | 'connected' | 'disconnected'
type ExecutionStreamProps = {
  apiKey: string
  onDataChanged?: () => void
  onConnectionStatusChange?: (status: StreamStatus) => void
}

export default function ExecutionStream({ apiKey, onDataChanged, onConnectionStatusChange }: ExecutionStreamProps) {
  const [connected, setConnected] = useState(false)
  const [error, setError] = useState('')
  const [events, setEvents] = useState<TraceEvent[]>([])
  const [usage, setUsage] = useState<TenantUsage | null>(null)
  const [deadLetters, setDeadLetters] = useState<DeadLetter[]>([])
  const [deadLetterError, setDeadLetterError] = useState('')
  const [discardingId, setDiscardingId] = useState('')

  useEffect(() => {
    let socket: WebSocket | undefined
    let cancelled = false
    if (!apiKey) {
      onConnectionStatusChange?.('idle')
      return
    }
    onConnectionStatusChange?.('connecting')

    const connect = async () => {
      try {
        const response = await fetch(apiUrl('/api/executions/stream-ticket'), {
          method: 'POST', headers: { 'x-api-key': apiKey },
        })
        const ticketResult = await response.json().catch(() => ({}))
        if (!response.ok) throw new Error(ticketResult.message || 'Could not authenticate stream')
        if (cancelled) return
        setError('')

        const [usageResponse, deadLetterResponse] = await Promise.all([
          fetch(apiUrl('/api/executions/usage'), { headers: { 'x-api-key': apiKey } }),
          fetch(apiUrl('/api/executions/dead-letters'), { headers: { 'x-api-key': apiKey } }),
        ])
        if (!usageResponse.ok) throw new Error('Could not load tenant usage')
        if (!deadLetterResponse.ok) throw new Error('Could not load dead-letter queue')
        const [usageResult, deadLetterResult] = await Promise.all([usageResponse.json(), deadLetterResponse.json()])
        if (!cancelled) {
          setUsage(usageResult as TenantUsage)
          setDeadLetters(deadLetterResult.items || [])
          setDeadLetterError('')
        }
        if (cancelled) return

        socket = new WebSocket(`${websocketBase()}/ws?ticket=${encodeURIComponent(ticketResult.ticket)}`)
        socket.onopen = () => {
          setConnected(true)
          onConnectionStatusChange?.('connected')
        }
        socket.onclose = () => {
          setConnected(false)
          onConnectionStatusChange?.('disconnected')
        }
        socket.onerror = () => {
          setError('WebSocket connection failed')
          onConnectionStatusChange?.('disconnected')
        }
        socket.onmessage = message => {
          try {
            const event = JSON.parse(message.data) as TraceEvent
            if (event.type === 'LIVE_EXECUTION_TRACE') setEvents(current => [event, ...current].slice(0, 100))
          } catch {
            setError('Received an invalid trace event')
          }
        }
      } catch (cause) {
        if (!cancelled) {
          setError(cause instanceof Error ? cause.message : 'Unable to connect')
          onConnectionStatusChange?.('disconnected')
        }
      }
    }

    void connect()
    return () => { cancelled = true; socket?.close() }
  }, [apiKey, onConnectionStatusChange])

  const discardDeadLetter = async (id: string) => {
    setDiscardingId(id)
    setDeadLetterError('')
    try {
      const response = await fetch(apiUrl(`/api/executions/dead-letters/${id}/discard`), {
        method: 'POST', headers: { 'x-api-key': apiKey },
      })
      const result = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(result.message || 'Could not discard dead letter')
      setDeadLetters(current => current.map(item => item._id === id ? { ...item, status: 'discarded' } : item))
      onDataChanged?.()
    } catch (cause) {
      setDeadLetterError(cause instanceof Error ? cause.message : 'Could not discard dead letter')
    } finally {
      setDiscardingId('')
    }
  }

  return <section className="workflow-section">
    <div className="section-heading">
      <div><h3>Live Execution Trace</h3><p>{connected ? 'Connected' : apiKey ? 'Connecting to the realtime service' : 'Connect with a tenant API key above'}</p></div>
    </div>
    {usage && <p>Usage for {usage.day}: {usage.usage.executionsToday} executions, {usage.usage.activeExecutions} active, {usage.usage.workflows} workflows. Limits: {Object.entries(usage.quotas).map(([name, limit]) => `${name} ${limit}`).join(' · ') || 'not configured'}.</p>}
    {error && <p role="alert">{error}</p>}
    <div style={{ maxHeight: 280, overflow: 'auto', marginTop: 12 }}>
      {events.map((event, index) => <div key={event.eventId || `${event.timestamp}-${index}`} style={{ padding: 8, borderBottom: '1px solid #eee' }}>
        <strong>{event.eventType}</strong> · {event.status} · {event.data?.nodeId ? `node ${String(event.data.nodeId)}` : ''}
        <small style={{ display: 'block', color: '#777' }}>{event.timestamp}</small>
      </div>)}
      {!events.length && <small>No trace events received yet.</small>}
    </div>
    <div style={{ marginTop: 24 }}>
      <div className="section-heading"><div><h3>Dead Letter Queue</h3><p>Failed workflow steps requiring review</p></div><span>{deadLetters.filter(item => item.status === 'pending_review').length} pending</span></div>
      {deadLetterError && <p role="alert">{deadLetterError}</p>}
      {deadLetters.map(item => <div key={item._id} className="system-status" style={{ alignItems: 'flex-start', gap: 12 }}>
        <div style={{ flex: 1 }}><strong>{item.failureType} · node {item.nodeId}</strong><small style={{ display: 'block' }}>{item.lastError} · attempts: {item.attempts}</small><small>Execution {item.executionId} · {item.status}</small></div>
        {item.status === 'pending_review' && <button className="view-button" disabled={discardingId === item._id} onClick={() => void discardDeadLetter(item._id)}>{discardingId === item._id ? 'Discarding…' : 'Discard'}</button>}
      </div>)}
      {!deadLetters.length && <small>No dead-letter records.</small>}
    </div>
  </section>
}
