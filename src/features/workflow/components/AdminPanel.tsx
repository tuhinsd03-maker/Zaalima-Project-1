import { useState, type FormEvent } from 'react'
import { apiUrl } from '../../../lib/api'

type Tenant = {
  _id: string; name: string; slug: string; plan: string; status: string
  quotas?: { maxWorkflows?: number; maxDailyExecutions?: number; maxConcurrentExecutions?: number }
}
type AdminPanelProps = { onTenantApiKey: (apiKey: string) => void }

export default function AdminPanel({ onTenantApiKey }: AdminPanelProps) {
  const [adminSecret, setAdminSecret] = useState('')
  const [name, setName] = useState('')
  const [slug, setSlug] = useState('')
  const [tenants, setTenants] = useState<Tenant[]>([])
  const [editingTenantId, setEditingTenantId] = useState('')
  const [tenantName, setTenantName] = useState('')
  const [tenantPlan, setTenantPlan] = useState('')
  const [tenantStatus, setTenantStatus] = useState('')
  const [tenantQuotas, setTenantQuotas] = useState({ maxWorkflows: '', maxDailyExecutions: '', maxConcurrentExecutions: '' })
  const [metrics, setMetrics] = useState<Record<string, unknown> | null>(null)
  const [generatedKey, setGeneratedKey] = useState('')
  const [message, setMessage] = useState('')
  const [working, setWorking] = useState(false)

  const adminFetch = async (path: string, init: RequestInit = {}) => {
    const response = await fetch(apiUrl(path), {
      ...init,
      headers: { 'content-type': 'application/json', 'x-admin-secret': adminSecret, ...init.headers },
    })
    const result = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(result.message || 'Admin request failed')
    return result
  }

  const loadTenants = async () => {
    setWorking(true)
    setMessage('')
    try {
      const result = await adminFetch('/api/tenant')
      setTenants(result.tenants || [])
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : 'Could not load tenants')
    } finally {
      setWorking(false)
    }
  }

  const createTenant = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setWorking(true)
    setMessage('')
    setGeneratedKey('')
    try {
      const result = await adminFetch('/api/tenant/register', {
        method: 'POST', body: JSON.stringify({ name, slug }),
      })
      setName('')
      setSlug('')
      await loadTenants()
      setMessage(`Tenant ${result.tenant.name} created. Generate an API key to connect it.`)
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : 'Could not create tenant')
      setWorking(false)
    }
  }

  const generateKey = async (tenantId: string) => {
    setWorking(true)
    setMessage('')
    try {
      const result = await adminFetch(`/api/tenant/${tenantId}/api-key`, { method: 'POST' })
      setGeneratedKey(result.apiKey)
      setMessage('API key generated. It is shown once; copy it before leaving this panel.')
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : 'Could not generate tenant key')
    } finally {
      setWorking(false)
    }
  }

  const loadMetrics = async () => {
    setWorking(true)
    setMessage('')
    try {
      setMetrics(await adminFetch('/api/admin/metrics'))
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : 'Could not load metrics')
    } finally {
      setWorking(false)
    }
  }

  const saveTenant = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!editingTenantId) return
    setWorking(true)
    setMessage('')
    try {
      const quotas = Object.fromEntries(Object.entries(tenantQuotas)
        .filter(([, value]) => value.trim() !== '')
        .map(([key, value]) => [key, Number(value)]))
      await adminFetch(`/api/tenant/${editingTenantId}`, {
        method: 'PUT',
        body: JSON.stringify({ name: tenantName, plan: tenantPlan, status: tenantStatus, quotas }),
      })
      setEditingTenantId('')
      await loadTenants()
      setMessage('Tenant settings updated.')
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : 'Could not update tenant')
      setWorking(false)
    }
  }

  return <details className="workflow-section">
    <summary style={{ cursor: 'pointer', fontWeight: 700 }}>Admin: tenants and service metrics</summary>
    <p>Admin secret stays in this page session and is sent only to admin-protected endpoints.</p>
    <label style={{ display: 'block', maxWidth: 520 }}>Admin secret
      <input type="password" autoComplete="new-password" value={adminSecret} onChange={event => setAdminSecret(event.target.value)}
        style={{ display: 'block', width: '100%', boxSizing: 'border-box', marginTop: 5, padding: 10 }} />
    </label>
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', margin: '12px 0' }}>
      <button className="view-button" disabled={!adminSecret || working} onClick={() => void loadTenants()}>Load tenants</button>
      <button className="view-button" disabled={!adminSecret || working} onClick={() => void loadMetrics()}>Load metrics</button>
    </div>
    <form onSubmit={event => void createTenant(event)} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
      <input required placeholder="Tenant name" value={name} onChange={event => setName(event.target.value)} />
      <input required placeholder="Tenant slug" value={slug} onChange={event => setSlug(event.target.value)} />
      <button className="create-button" disabled={!adminSecret || working}>Create tenant</button>
    </form>
    {message && <p role="status">{message}</p>}
    {generatedKey && <div style={{ marginTop: 10 }}>
      <label>New tenant API key (copy now)
        <input readOnly type="password" value={generatedKey} onFocus={event => event.currentTarget.select()}
          style={{ display: 'block', width: '100%', boxSizing: 'border-box', marginTop: 5, padding: 10 }} />
      </label>
      <button className="view-button" style={{ marginTop: 8 }} onClick={() => onTenantApiKey(generatedKey)}>Connect this tenant</button>
      <button className="view-button" style={{ marginTop: 8, marginLeft: 8 }} onClick={() => void navigator.clipboard?.writeText(generatedKey)}>Copy key</button>
    </div>}
    {tenants.map(tenant => <div key={tenant._id} style={{ padding: '12px 0', borderBottom: '1px solid #eee' }}>
      <div className="system-status">
        <span><strong>{tenant.name}</strong><small style={{ display: 'block' }}>{tenant.slug} · {tenant.plan} · {tenant.status}</small></span>
        <button className="view-button" disabled={working} onClick={() => void generateKey(tenant._id)}>Generate API key</button>
        <button className="view-button" disabled={working} onClick={() => {
          setEditingTenantId(tenant._id)
          setTenantName(tenant.name)
          setTenantPlan(tenant.plan)
          setTenantStatus(tenant.status)
          setTenantQuotas({
            maxWorkflows: tenant.quotas?.maxWorkflows?.toString() || '',
            maxDailyExecutions: tenant.quotas?.maxDailyExecutions?.toString() || '',
            maxConcurrentExecutions: tenant.quotas?.maxConcurrentExecutions?.toString() || '',
          })
        }}>Edit tenant</button>
      </div>
      {editingTenantId === tenant._id && <form onSubmit={event => void saveTenant(event)} style={{ display: 'grid', gap: 8, gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', marginTop: 10 }}>
        <input required aria-label="Tenant name" value={tenantName} onChange={event => setTenantName(event.target.value)} />
        <input required aria-label="Tenant plan" value={tenantPlan} onChange={event => setTenantPlan(event.target.value)} />
        <input required aria-label="Tenant status" value={tenantStatus} onChange={event => setTenantStatus(event.target.value)} />
        <input type="number" min="1" aria-label="Maximum workflows" placeholder="Max workflows" value={tenantQuotas.maxWorkflows} onChange={event => setTenantQuotas(current => ({ ...current, maxWorkflows: event.target.value }))} />
        <input type="number" min="1" aria-label="Maximum daily executions" placeholder="Max daily executions" value={tenantQuotas.maxDailyExecutions} onChange={event => setTenantQuotas(current => ({ ...current, maxDailyExecutions: event.target.value }))} />
        <input type="number" min="1" aria-label="Maximum concurrent executions" placeholder="Max concurrent executions" value={tenantQuotas.maxConcurrentExecutions} onChange={event => setTenantQuotas(current => ({ ...current, maxConcurrentExecutions: event.target.value }))} />
        <button className="create-button" disabled={working}>Save tenant settings</button>
        <button className="view-button" type="button" onClick={() => setEditingTenantId('')}>Cancel</button>
      </form>}
    </div>)}
    {metrics && <pre style={{ maxHeight: 320, overflow: 'auto', padding: 12, background: '#f6f5fa', borderRadius: 8 }}>{JSON.stringify(metrics, null, 2)}</pre>}
  </details>
}
