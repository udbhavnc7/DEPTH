import { useMemo, useState } from 'react'
import { VersionBadge } from '../components/Common'

export default function CorpusView({ corpora }) {
  const [filter, setFilter] = useState('')
  const docs = useMemo(() => (corpora?.documents ?? []).filter((d) => d.page.includes(filter)), [corpora, filter])
  if (!corpora) return null
  const c = corpora.corpora[0]
  const idx = corpora.index
  return (
    <section>
      <header className="page-head">
        <h1>Corpus manager</h1>
        <p>{c.title}. {c.license}</p>
      </header>
      <div className="cards">
        {c.versions.map((v) => (
          <div key={v.version} className="card stat">
            <VersionBadge version={v.version} />
            <div className="big">{v.release}</div>
            <div>{v.documents} documents · {v.chunks} chunks</div>
          </div>
        ))}
        <div className="card stat">
          <div className="label">Index</div>
          <div className="big mono">{idx.index_version}</div>
          <div>built {idx.built_at}</div>
          <div>{corpora.stale ? <span className="pill warn">stale: manifest changed</span> : <span className="pill ok">matches manifest {idx.manifest_hash}</span>}</div>
        </div>
        <div className="card stat">
          <div className="label">BM25 / dense</div>
          <div>{idx.bm25.terms.toLocaleString()} terms · {idx.bm25.postings.toLocaleString()} postings</div>
          <div>k1={idx.bm25.k1} b={idx.bm25.b} avgdl={idx.bm25.avgdl}</div>
          <div className="mono">{idx.embed_model}</div>
          <div>build s: {Object.entries(idx.timings_s).map(([k, v]) => `${k} ${v}`).join(' · ')}</div>
        </div>
      </div>
      <div className="card">
        <div className="row">
          <h3>Allowlisted snapshot</h3>
          <input className="small" placeholder="filter pages" value={filter} onChange={(e) => setFilter(e.target.value)} />
        </div>
        <table>
          <thead><tr><th>Version</th><th>Page</th><th>Status</th><th>Chunks</th><th>SHA-256</th><th>Fetched</th></tr></thead>
          <tbody>
            {docs.map((d) => (
              <tr key={d.version + d.page} className={d.status !== 200 ? 'muted' : ''}>
                <td><VersionBadge version={d.version} /></td>
                <td><a href={d.url} target="_blank" rel="noreferrer">{d.page}</a></td>
                <td>{d.status === 200 ? 'ok' : `absent (HTTP ${d.status})`}</td>
                <td>{d.chunks}</td>
                <td className="mono">{d.sha256 ? d.sha256.slice(0, 12) : '—'}</td>
                <td className="mono">{d.fetched_at}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
