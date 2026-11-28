import { useState } from 'react'
import { api } from '../api'
import { Heading, Spinner, VersionBadge, VersionPicker } from '../components/Common'

const COLUMNS = [
  { id: 'bm25', title: 'BM25', sub: 'B0 · self-built inverted index' },
  { id: 'dense', title: 'Dense', sub: 'B1 · bge-small, exact search' },
  { id: 'hybrid', title: 'Hybrid RRF', sub: 'E1 · reciprocal rank fusion' },
  { id: 'hybrid_rerank', title: 'Hybrid + rerank', sub: 'E2 · cross-encoder top-N' },
]
const PAIRS = [
  { q: 'max_connections', v: '17' },
  { q: 'the server rejects clients when the connection pool is overloaded', v: '17' },
  { q: 'pg_basebackup -D', v: '17' },
  { q: 'SQLSTATE 40P01', v: '16' },
  { q: 'Which statistics view reports checkpoint counts and timing?', v: '16' },
  { q: 'Which statistics view reports checkpoint counts and timing?', v: '17' },
]

function Contribution({ hit, method }) {
  const c = hit.contributions || {}
  if (method === 'bm25') {
    const terms = Object.entries(c.terms || {}).sort((a, b) => b[1] - a[1]).slice(0, 4)
    return <div className="contrib">{terms.map(([t, s]) => <span key={t} className="term">{t} <b>{s}</b></span>)}</div>
  }
  if (method === 'hybrid' || method === 'hybrid_rerank') {
    const b = c.bm25, d = c.dense
    return (
      <div className="contrib">
        <span className={b ? 'term bm25' : 'term absent'}>BM25 {b ? `#${b.rank}` : '—'}</span>
        <span className={d ? 'term dense' : 'term absent'}>dense {d ? `#${d.rank}` : '—'}</span>
        {c.fused_rank && (
          <span className={`term ${c.fused_rank > hit.rank ? 'up' : c.fused_rank < hit.rank ? 'down' : ''}`}>
            fused #{c.fused_rank} → #{hit.rank}
          </span>
        )}
      </div>
    )
  }
  return null
}

export default function LabView({ versions, onOpenSource }) {
  const [query, setQuery] = useState(PAIRS[0].q)
  const [version, setVersion] = useState('17')
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [hover, setHover] = useState(null)

  async function run(q = query, v = version) {
    setLoading(true); setError(null)
    try {
      setData(await api.search({ query: q, version: v, compare: true, top_k: 10 }))
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }
  const route = data && Object.values(data.results)[0].route

  return (
    <section>
      <header className="page-head">
        <h1>Retrieval Lab</h1>
        <p>Compare candidate lists side by side. The version filter is applied to every retriever before top-K; hover a hit to track it across methods.</p>
      </header>
      <form className="card query" onSubmit={(e) => { e.preventDefault(); run() }}>
        <div className="row">
          <VersionPicker versions={versions} value={version} onChange={setVersion} />
        </div>
        <div className="row">
          <input value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Query" />
          <button className="primary" disabled={loading}>Compare</button>
        </div>
        <div className="examples">
          {PAIRS.map((p) => (
            <button type="button" key={p.q + p.v} onClick={() => { setQuery(p.q); setVersion(p.v); run(p.q, p.v) }}>
              {p.q} <small>PG {p.v}</small>
            </button>
          ))}
        </div>
      </form>
      {loading && <Spinner label="Running four retrieval pipelines" />}
      {error && <div className="card state error">{error}</div>}
      {data && !loading && (
        <>
          <div className="card route">
            <span>Router: <b className={`route-${route.route}`}>{route.route}</b></span>
            <span>identifiers: {route.identifiers.length ? route.identifiers.map((i) => <code key={i}>{i}</code>) : '—'}</span>
            <span>identifier ratio {route.identifier_ratio}</span>
            <span className="mono">trace {data.trace_id}</span>
          </div>
          <div className="lab-grid">
            {COLUMNS.map((col) => {
              const r = data.results[col.id]
              return (
                <div key={col.id} className="lab-col">
                  <header>
                    <h3>{col.title}</h3>
                    <small>{col.sub}</small>
                    <div className="lat">{r.timings_ms.total} ms</div>
                  </header>
                  {r.hits.length === 0 && <div className="empty">No candidates in this version.</div>}
                  {r.hits.map((h) => (
                    <button key={h.chunk_id}
                      className={`hit ${hover === h.chunk_id ? 'hl' : ''} ${h.version !== version && version ? 'violation' : ''}`}
                      onMouseEnter={() => setHover(h.chunk_id)} onMouseLeave={() => setHover(null)}
                      onClick={() => onOpenSource({ id: h.chunk_id })}>
                      <div className="hit-top">
                        <span className="rank">{h.rank}</span>
                        <VersionBadge version={h.version} />
                        <span className="score">{h.score.toFixed(h.score < 1 ? 4 : 2)}</span>
                      </div>
                      <Heading heading={h.heading} />
                      <div className="snippet">{h.text.slice(0, 140)}…</div>
                      <Contribution hit={h} method={col.id} />
                    </button>
                  ))}
                </div>
              )
            })}
          </div>
        </>
      )}
    </section>
  )
}
