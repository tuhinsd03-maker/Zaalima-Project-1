const apiBase = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '')

export const apiUrl = (path: string) => `${apiBase}${path.startsWith('/') ? path : `/${path}`}`

export const websocketBase = () => {
  if (import.meta.env.VITE_WS_URL) return import.meta.env.VITE_WS_URL.replace(/\/$/, '')
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  if (import.meta.env.DEV) return `${protocol}//${window.location.host}`
  return `${protocol}//${window.location.hostname}:8080`
}
