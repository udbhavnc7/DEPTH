export function VersionPicker({ versions, value, onChange, allowAny = true }) {
  const opts = [...versions.map((v) => v.version), ...(allowAny ? [null] : [])]
  return (
    <div className="segmented" role="radiogroup" aria-label="PostgreSQL version">
      {opts.map((v) => (
        <button key={v ?? 'any'} role="radio" aria-checked={value === v} className={value === v ? 'on' : ''} onClick={() => onChange(v)}>
          {v ? `PG ${v}` : 'Any'}
        </button>
      ))}
    </div>
  )
}

export function VersionBadge({ version }) {
  return <span className={`vbadge v${version}`}>PG {version}</span>
}

export function Heading({ heading }) {
  const parts = heading.slice(-2)
  return <span className="heading">{parts.join(' › ')}</span>
}

export function Timings({ timings }) {
  if (!timings) return null
  return (
    <div className="timings">
      {Object.entries(timings).map(([k, v]) => (
        <span key={k}>
          {k} <b>{v}</b> ms
        </span>
      ))}
    </div>
  )
}

export function Spinner({ label = 'Working' }) {
  return <div className="spinner">{label}…</div>
}
