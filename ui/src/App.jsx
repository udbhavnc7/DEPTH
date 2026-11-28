import { useEffect, useState } from 'react'
import { api } from './api'
import AskView from './views/AskView'
import LabView from './views/LabView'
import CorpusView from './views/CorpusView'
import BenchView from './views/BenchView'
import SourceDrawer from './components/SourceDrawer'

const TABS = [
  { id: 'ask', label: 'Ask', hint: 'Cited answers' },
  { id: 'lab', label: 'Retrieval Lab', hint: 'BM25 vs dense vs hybrid' },
  { id: 'corpus', label: 'Corpus', hint: 'Versions & index' },
  { id: 'bench', label: 'Benchmark', hint: 'Offline evaluation' },
]

export default function App() {
  const [tab, setTab] = useState(() => window.location.hash.slice(1) || 'ask')
  const [corpora, setCorpora] = useState(null)
  const [error, setError] = useState(null)
  const [source, setSource] = useState(null)

  useEffect(() => {
    api.corpora().then(setCorpora).catch((e) => setError(e.message))
  }, [])
  useEffect(() => {
    window.location.hash = tab
  }, [tab])

  const versions = corpora?.corpora?.[0]?.versions ?? []

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <span className="logo">DEPTH</span>
          <span className="tagline">Find the right passage for the right version.</span>
        </div>
        <nav>
          {TABS.map((t) => (
            <button key={t.id} className={tab === t.id ? 'nav active' : 'nav'} onClick={() => setTab(t.id)}>
              <span>{t.label}</span>
              <small>{t.hint}</small>
            </button>
          ))}
        </nav>
        <div className="sidebar-foot">
          {corpora && (
            <>
              <div>PostgreSQL {versions.map((v) => v.release || v.version).join(' · ')}</div>
              <div className="mono">index {corpora.index.index_version}</div>
              {corpora.stale ? <div className="pill warn">stale index</div> : <div className="pill ok">index fresh</div>}
            </>
          )}
        </div>
      </aside>
      <main>
        {error && <div className="card state error">API unavailable: {error}. Start it with <code>depth serve</code>.</div>}
        {corpora?.stale && (
          <div className="banner warn">
            The corpus manifest changed after this index was built. Results may not reflect the current snapshot — run <code>depth build</code>.
          </div>
        )}
        {tab === 'ask' && <AskView versions={versions} onOpenSource={setSource} />}
        {tab === 'lab' && <LabView versions={versions} onOpenSource={setSource} />}
        {tab === 'corpus' && <CorpusView corpora={corpora} />}
        {tab === 'bench' && <BenchView />}
      </main>
      {source && <SourceDrawer key={source.id} {...source} onClose={() => setSource(null)} onNavigate={(id) => setSource({ ...source, id, hash: undefined })} />}
    </div>
  )
}
