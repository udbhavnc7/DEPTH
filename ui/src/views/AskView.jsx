import { useState } from 'react'
import { api } from '../api'
import { Heading, Spinner, Timings, VersionBadge, VersionPicker } from '../components/Common'

const EXAMPLES = [
  { q: 'What is the default value of max_connections?', v: '17' },
  { q: 'How can I limit how long a transaction runs?', v: '17' },
  { q: 'How do I set transaction_timeout?', v: '16' },
  { q: 'transaction_timeout', v: null },
  { q: 'What does SQLSTATE 40P01 mean?', v: '16' },
  { q: 'How do I configure Kubernetes autoscaling for Postgres pods?', v: '17' },
]
const METHODS = ['hybrid_rerank', 'adaptive_rerank', 'hybrid', 'adaptive', 'bm25', 'dense']

function Preview({ p, onOpenSource }) {
  return (
    <button className="preview" onClick={() => onOpenSource({ id: p.chunk_id })}>
      <div><VersionBadge version={p.version} /> <Heading heading={p.heading} /></div>
      <div className="snippet">{p.snippet}…</div>
    </button>
  )
}

function Answer({ r, onOpenSource }) {
  return (
    <div className="card answer">
      <div className="answer-head">
        <span className="pill ok">answered</span>
        <VersionBadge version={r.version} />
        <span className="pill" title={`threshold ${r.threshold}`}>confidence {r.confidence}</span>
        {r.citations_verified ? <span className="pill ok">all quotes verified verbatim</span> : <span className="pill warn">unverified quote</span>}
      </div>
      {r.version_note && <div className="note">{r.version_note}</div>}
      <div className="answer-body">
        {r.answer.map((s, i) =>
          s.kind === 'code' ? (
            <pre key={i}>{s.text.replace(/^```\n?|\n?```$/g, '')}<sup className="cite">[{s.cite}]</sup></pre>
          ) : (
            <p key={i}>
              {s.text}{' '}
              <button className="cite" onClick={() => onOpenSource({ id: r.citations[s.cite - 1].chunk_id, hash: r.citations[s.cite - 1].hash, quote: s.text })}>[{s.cite}]</button>
            </p>
          ),
        )}
      </div>
      <ol className="citations">
        {r.citations.map((c) => (
          <li key={c.n}>
            <span className="n">[{c.n}]</span>
            <VersionBadge version={c.version} />
            <button className="link" onClick={() => onOpenSource({ id: c.chunk_id, hash: c.hash, quote: c.quote })}><Heading heading={c.heading} /></button>
            <a href={c.url} target="_blank" rel="noreferrer" className="ext">postgresql.org ↗</a>
            <code className="hash">#{c.hash}</code>
          </li>
        ))}
      </ol>
      <div className="note">Answer sentences are extracted verbatim from the cited sections; nothing is paraphrased or invented.</div>
    </div>
  )
}

export default function AskView({ versions, onOpenSource }) {
  const [query, setQuery] = useState(EXAMPLES[0].q)
  const [version, setVersion] = useState('17')
  const [method, setMethod] = useState('hybrid_rerank')
  const [result, setResult] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [saved, setSaved] = useState(null)
  const [showTrace, setShowTrace] = useState(false)

  async function run(q = query, v = version) {
    setLoading(true); setError(null); setSaved(null)
    try {
      setResult(await api.ask({ query: q, version: v, method }))
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <section>
      <header className="page-head">
        <h1>Ask the PostgreSQL docs</h1>
        <p>Version-scoped retrieval, cited extractive answers, and abstention when the evidence is not there.</p>
      </header>
      <form className="card query" onSubmit={(e) => { e.preventDefault(); run() }}>
        <div className="row">
          <VersionPicker versions={versions} value={version} onChange={setVersion} />
          <label className="select">
            method
            <select value={method} onChange={(e) => setMethod(e.target.value)}>
              {METHODS.map((m) => <option key={m}>{m}</option>)}
            </select>
          </label>
        </div>
        <div className="row">
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Ask a PostgreSQL question…" aria-label="Question" />
          <button className="primary" disabled={loading || !query.trim()}>Ask</button>
        </div>
        <div className="examples">
          {EXAMPLES.map((ex) => (
            <button type="button" key={ex.q + ex.v} onClick={() => { setQuery(ex.q); setVersion(ex.v); run(ex.q, ex.v) }}>
              {ex.q} <small>{ex.v ? `PG ${ex.v}` : 'any version'}</small>
            </button>
          ))}
        </div>
      </form>

      {loading && <Spinner label="Retrieving and reranking" />}
      {error && <div className="card state error">{error}</div>}
      {result && !loading && (
        <>
          {result.status === 'answered' && <Answer r={result} onOpenSource={onOpenSource} />}
          {result.status === 'needs_version' && (
            <div className="card state warn">
              <h3>Which version?</h3>
              <p>{result.message}</p>
              <div className="row">
                {result.options.map((v) => (
                  <button key={v} className="primary" onClick={() => { setVersion(v); run(query, v) }}>Answer for PG {v}</button>
                ))}
              </div>
              <div className="previews">
                {Object.values(result.previews).map((p) => <Preview key={p.chunk_id} p={p} onOpenSource={onOpenSource} />)}
              </div>
            </div>
          )}
          {result.status === 'not_in_version' && (
            <div className="card state warn">
              <h3>Not in PostgreSQL {result.version}</h3>
              <p>{result.message}</p>
              <p className="muted">The passage below is from another version and was not used to answer:</p>
              <div className="previews">{result.references.map((p) => <Preview key={p.chunk_id} p={p} onOpenSource={onOpenSource} />)}</div>
            </div>
          )}
          {result.status === 'abstain' && (
            <div className="card state neutral">
              <h3>No reliable evidence</h3>
              <p>{result.message}</p>
              {result.confidence != null && <p className="muted">Confidence {result.confidence} is below the calibrated threshold {result.threshold}.</p>}
              {result.nearest && (
                <>
                  <p className="muted">Closest passages (not sufficient to answer):</p>
                  <div className="previews">{result.nearest.map((p) => <Preview key={p.chunk_id} p={p} onOpenSource={onOpenSource} />)}</div>
                </>
              )}
            </div>
          )}
          <div className="card footer-row">
            <Timings timings={result.timings_ms} />
            <div className="row">
              <button onClick={() => setShowTrace(!showTrace)}>{showTrace ? 'Hide' : 'Show'} trace</button>
              <button onClick={() => api.save(result.trace_id).then((s) => setSaved(s.id))} disabled={!!saved}>
                {saved ? `Saved (${saved})` : 'Save result'}
              </button>
            </div>
          </div>
          {showTrace && <pre className="trace">{JSON.stringify({ trace_id: result.trace_id, evidence_pack: result.evidence_pack, identifier_presence: result.identifier_presence, route: result.search?.route, config: result.search?.config }, null, 2)}</pre>}
        </>
      )}
    </section>
  )
}
