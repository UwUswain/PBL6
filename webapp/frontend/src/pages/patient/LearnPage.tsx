import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'

import LEARN from '../../content/learn_text.json'
import TEXT from '../../content/patient_text.json'
import { useI18n } from '../../lib/i18n'
import { HEIGHT, REGIONS, VIEWS, WIDTH, type BrainRegion, type BrainView } from '../../lib/brainDiagram'

// General knowledge only: this page never reads the patient's results.
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

export default function LearnPage() {
  const { lang } = useI18n()
  const L = LEARN[lang]
  const P = TEXT[lang]
  const from = (useLocation().state as { from?: string } | null)?.from  // set by the result page's link
  const [picked, setPicked] = useState<BrainRegion>('frontal')
  const [view, setView] = useState<BrainView>('lateral')
  const V = VIEWS[view]
  const name = (r: BrainRegion) => cap(P.region_names[r])
  const area = (r: BrainRegion, d: string) => (
    <path key={r} d={d} data-region={r} className={r === picked ? 'on' : undefined} onClick={() => setPicked(r)} />
  )
  const below = Object.entries(V.below).map(([r, d]) => area(r as BrainRegion, d))

  return (
    <section className="patient-page learn-page">
      {from && <p className="back-link"><Link to={from}>← {L.back}</Link></p>}
      <h1>{L.title}</h1>
      <p className="muted">{L.intro}</p>

      <div className="card region-explorer">
        <div className="account-row">
          <h2>{view === 'lateral' ? L.title_lateral : L.title_medial}</h2>
          <div className="row-actions nowrap" role="group">
            {(['lateral', 'medial'] as const).map((v) => (
              <button key={v} type="button" className="btn-small" aria-pressed={v === view} onClick={() => setView(v)}>{v === 'lateral' ? L.view_lateral : L.view_medial}</button>
            ))}
          </div>
        </div>
        <p className="muted small">{L.explorer_hint}</p>
        <div className="explorer-grid">
          <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={view === 'lateral' ? L.alt_lateral : L.alt_medial}>
            <defs><clipPath id={`cerebrum-${view}`}><path d={V.cerebrum} /></clipPath></defs>
            {V.belowFirst && below}
            <path className="decor" d={V.cerebrum} />
            <g clipPath={`url(#cerebrum-${view})`}>{Object.entries(V.lobes).map(([r, d]) => area(r as BrainRegion, d))}</g>
            <path className="outline" d={V.cerebrum} />
            {V.lines.map((d) => <path key={d} className="groove" d={d} />)}
            {V.decor.map((d) => <path key={d} className="decor" d={d} />)}
            {!V.belowFirst && below}
            {REGIONS.map((r, i) => (
              <text key={r} x={V.labels[r][0]} y={V.labels[r][1]} className={r === picked ? 'on' : undefined} aria-hidden="true">{i + 1}</text>
            ))}
            <text className="side" x={40} y={290}>{L.front}</text>
            <text className="side" x={360} y={290}>{L.back_side}</text>
          </svg>
          <div>
            <div className="region-list" role="group" aria-label={L.explorer_pick}>
              {REGIONS.map((r, i) => (
                <button key={r} type="button" className="btn-small" aria-pressed={r === picked} onClick={() => setPicked(r)}>
                  <span className="num" aria-hidden="true">{i + 1}</span>{name(r)}
                </button>
              ))}
            </div>
            <div className="region-info" aria-live="polite">
              <h3>{name(picked)}</h3>
              <p>{L.region_text[picked]}</p>
            </div>
          </div>
        </div>
        <p className="muted small">{L.explorer_deep}</p>
        <p className="muted small">{L.explorer_source}</p>
        <p className="muted small">{L.sources_label}: {L.sources.map((s, i) => (
          <span key={s.url}>{i > 0 && ' · '}<a href={s.url} target="_blank" rel="noreferrer">{s.label}</a></span>
        ))}</p>
      </div>

      <div className="card patient-text">
        <details>
          <summary>{P.what_title}</summary>
          <p>{P.what}</p>
        </details>
        <details>
          <summary>{P.limits_title}</summary>
          <ul>{P.limits.map((x) => <li key={x}>{x}</li>)}</ul>
        </details>
        <details>
          <summary>{P.questions_title}</summary>
          <ul>{P.questions.map((x) => <li key={x}>{x}</li>)}</ul>
        </details>
      </div>
    </section>
  )
}
