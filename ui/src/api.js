async function request(path, options = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
    body: options.body ? JSON.stringify(options.body) : undefined,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.detail || `HTTP ${res.status}`)
  return data
}

export const api = {
  corpora: () => request('/api/corpora'),
  ask: (body) => request('/api/ask', { method: 'POST', body }),
  search: (body) => request('/api/search', { method: 'POST', body }),
  chunk: (id, hash) => request(`/api/chunks/${encodeURIComponent(id)}${hash ? `?hash=${encodeURIComponent(hash)}` : ''}`),
  report: () => request('/api/eval/report'),
  save: (trace_id, note = '') => request('/api/saved', { method: 'POST', body: { trace_id, note } }),
  saved: () => request('/api/saved'),
}
