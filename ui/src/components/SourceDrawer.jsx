import { useEffect, useState } from 'react'
import { api } from '../api'
import { VersionBadge } from './Common'

function Highlight({ text, quote }) {
  if (!quote || !text.includes(quote)) return <>{text}</>
  const i = text.indexOf(quote)
  return (
    <>
      {text.slice(0, i)}
      <mark>{quote}</mark>
      {text.slice(i + quote.length)}
    </>
  )
}

function blocks(text) {
  // Fenced code blocks may contain blank lines, so split them out before splitting paragraphs.
  return text.split(/(```\n[\s\S]*?\n```)/).flatMap((part) =>
    part.startsWith('```') ? [part] : part.split('\n\n').filter((p) => p.trim()),
  )
}

function ChunkText({ text, quote }) {
  return blocks(text).map((block, i) =>
    block.startsWith('```') ? (
      <pre key={i}>
        <Highlight text={block.replace(/^```\n?|\n?```$/g, '')} quote={quote} />
      </pre>
    ) : (
      <p key={i}>
        <Highlight text={block} quote={quote} />
      </p>
    ),
  )
}

export default function SourceDrawer({ id, hash, quote, onClose, onNavigate }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  useEffect(() => {
    api.chunk(id, hash).then(setData).catch((e) => setError(e.message))
  }, [id, hash])

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside className="drawer" onClick={(e) => e.stopPropagation()} aria-label="Source passage">
        <header>
          <button className="ghost" onClick={onClose} aria-label="Close">✕</button>
          <h2>Source passage</h2>
        </header>
        {error && <div className="state error">{error}</div>}
        {data && (
          <>
            <div className="meta-row">
              <VersionBadge version={data.chunk.version} />
              <span className="crumbs">{data.chunk.heading.join(' › ')}</span>
            </div>
            <div className="meta-grid">
              <span>Chunk</span><code>{data.chunk.id}</code>
              <span>Source</span><a href={data.chunk.doc_url} target="_blank" rel="noreferrer">{data.chunk.doc_url}</a>
              <span>Content hash</span><code>{data.chunk.hash}</code>
              <span>Offsets</span><code>{data.chunk.offsets.join('–')}</code>
            </div>
            <div className="note">Retrieved documentation is shown as quoted data. Commands are never executed.</div>
            <div className="section-chunks">
              {data.section.map((c) => (
                <div key={c.id} className={c.id === id ? 'chunk current' : 'chunk'}>
                  <ChunkText text={c.text} quote={c.id === id ? quote : null} />
                </div>
              ))}
            </div>
            <footer className="drawer-nav">
              {data.neighbours.prev && <button onClick={() => onNavigate(data.neighbours.prev)}>← previous chunk</button>}
              {data.other_versions.map((o) => (
                <button key={o} onClick={() => onNavigate(o)}>Same section in PG {o.slice(2, 4)}</button>
              ))}
              {data.neighbours.next && <button onClick={() => onNavigate(data.neighbours.next)}>next chunk →</button>}
            </footer>
          </>
        )}
      </aside>
    </div>
  )
}
