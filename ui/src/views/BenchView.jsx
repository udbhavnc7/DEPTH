import { useEffect, useState } from 'react'
import { api } from '../api'

const fmt = (m) => `${m.mean.toFixed(3)}`
const ci = (m) => `[${m.ci95[0].toFixed(2)}, ${m.ci95[1].toFixed(2)}]`

export default function BenchView() {
  const [rep, setRep] = useState(null)
  const [error, setError] = useState(null)
  useEffect(() => { api.report().then(setRep).catch((e) => setError(e.message)) }, [])
  if (error) return <div className="card state neutral">No benchmark report yet ({error}). Run <code>depth eval</code>.</div>
  if (!rep) return null
  const methods = Object.keys(rep.retrieval)
  const cats = [...new Set(methods.flatMap((m) => Object.keys(rep.retrieval[m].by_category)))]
  const best = (metric) => Math.max(...methods.map((m) => rep.retrieval[m][metric].mean))
  const a = rep.answers
  return (
    <section>
      <header className="page-head">
        <h1>Offline benchmark</h1>
        <p>{rep.n_questions} hand-judged questions · <b>{rep.split}</b> split (fusion settings and abstention threshold were tuned on dev only) · index <code>{rep.index.index_version}</code> · {rep.created_at}</p>
      </header>
      <div className="card">
        <h3>Retrieval baselines</h3>
        <table>
          <thead><tr><th></th><th>Method</th><th>Recall@5</th><th>Recall@10</th><th>MRR@10</th><th>NDCG@10</th><th>Version violations</th><th>p50 / p95 ms</th></tr></thead>
          <tbody>
            {methods.map((m) => {
              const r = rep.retrieval[m]
              return (
                <tr key={m}>
                  <td><b>{r.label}</b></td><td><code>{m}</code></td>
                  {['recall@5', 'recall@10', 'mrr@10', 'ndcg@10'].map((k) => (
                    <td key={k} className={r[k].mean === best(k) ? 'best' : ''}>{fmt(r[k])} <small>{ci(r[k])}</small></td>
                  ))}
                  <td className={r.version_violations ? 'bad' : 'good'}>{r.version_violations}</td>
                  <td>{r.latency_ms.p50} / {r.latency_ms.p95}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {rep.vs_strongest_single && (
          <p className="muted">
            Paired bootstrap ΔNDCG@10 vs strongest single retriever (<code>{rep.strongest_single}</code>):{' '}
            {Object.entries(rep.vs_strongest_single).map(([m, d]) => (
              <span key={m} className="term">{m} {d.mean_diff >= 0 ? '+' : ''}{d.mean_diff.toFixed(3)} [{d.ci95[0].toFixed(3)}, {d.ci95[1].toFixed(3)}]</span>
            ))}
          </p>
        )}
      </div>
      <div className="card">
        <h3>NDCG@10 by category</h3>
        <table>
          <thead><tr><th>Method</th>{cats.map((c) => <th key={c}>{c.replace('_', ' ')}</th>)}</tr></thead>
          <tbody>
            {methods.map((m) => (
              <tr key={m}><td><code>{m}</code></td>{cats.map((c) => <td key={c}>{rep.retrieval[m].by_category[c]?.['ndcg@10'] ?? '—'}</td>)}</tr>
            ))}
          </tbody>
        </table>
      </div>
      {a && (
        <div className="card">
          <h3>Grounded answers ({a.method})</h3>
          <div className="cards">
            {[
              ['Status accuracy', a.status_accuracy],
              ['Citation precision', a.citation_precision],
              ['Citations resolve', a.citations_resolve_rate],
              ['Quotes verified', a.citations_verified_rate],
              ['Abstention recall (negatives)', a.abstention_recall_on_negatives],
              ['False abstention (answerable)', a.false_abstention_rate],
              ['Clarification on missing version', a.clarification_rate_missing_version],
              ['Expected-fact accuracy', `${a.answer_expect_accuracy} (gold upper bound ${a.gold_evidence_upper_bound.answer_expect_accuracy})`],
              ['Wrong-version citations', a.wrong_version_citations],
              ['Latency p50 / p95', `${a.latency_ms.p50} / ${a.latency_ms.p95} ms`],
            ].map(([k, v]) => <div key={k} className="card stat"><div className="label">{k}</div><div className="big">{v ?? '—'}</div></div>)}
          </div>
        </div>
      )}
      <div className="charts">
        {['metrics_by_method', 'ndcg_by_category', 'latency'].map((c) => <img key={c} src={`/reports/${c}.png`} alt={c} />)}
      </div>
    </section>
  )
}
