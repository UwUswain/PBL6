import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useParams } from 'react-router-dom'

import TEXT from '../../content/patient_text.json'
import PatientForm, { PatientInfo } from '../../components/PatientForm'
import { api, ApiError, type Patient, type Region } from '../../lib/api'
import { ErrorState, Loading, useFeedback } from '../../components/Feedback'
import { useErrorText } from '../../lib/errors'
import { useI18n } from '../../lib/i18n'
import { useFormat } from '../doctor/common'

// NiiVue (~1 MB) only when a result is opened.
const PatientBrain = lazy(() => import('../../components/PatientBrain'))

interface Result {
  case_id: string
  study_date: string | null
  approved_at: string
  doctor_name: string
  patient_note: string | null
  show_functions: boolean
  edited_by_doctor: boolean
  stats: { volume_ml: number; lesion_count: number; hemisphere: string; regions?: Region[]; atlas_fit?: number }
}

type PatientText = (typeof TEXT)['vi']
const fill = (s: string, vars: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? ''))

// Same safety rules as the legacy patient mode (WEB_PLAN 5.1): name a region only when it holds enough of
// the lesion; name its function only when that region alone is large enough; hide all of it on a poor atlas fit.
const REGION_MIN_SHARE = 0.15, FUNCTION_MIN_SHARE = 0.2, FUNCTION_MIN_ML = 0.5, ATLAS_MIN_FIT = 0.8

function summary(P: PatientText, r: Result, num: (x: number, d?: number) => string): string[] {
  const s = r.stats
  if (!s.lesion_count) return [P.none]
  return [
    fill(P.volume, { volume: num(s.volume_ml, 1) }),
    s.lesion_count === 1 ? P.count_one : fill(P.count_many, { count: s.lesion_count }),
    (P as Record<string, unknown>)[`side_${s.hemisphere}`] as string | undefined,
    r.edited_by_doctor ? P.edited : undefined,
  ].filter((x): x is string => !!x)
}

function regionLines(P: PatientText, r: Result): string[] {
  const rows = (r.stats.regions ?? []).filter((x) => x.region && x.share >= REGION_MIN_SHARE)
  if (!rows.length || !((r.stats.atlas_fit ?? 0) >= ATLAS_MIN_FIT)) return []
  const names = P.region_names as Record<string, string>
  const sides = P.side_names as Record<string, string>
  const label = (x: Region) => (x.side ? fill(P.region_with_side, { region: names[x.region!], side: sides[x.side] }) : names[x.region!])
  const lines = rows.map((x) => fill(P.region_share, { pct: Math.round(x.share * 100), region: label(x) }))
  if (r.show_functions) {
    const funcs = rows.filter((x) => x.ml >= FUNCTION_MIN_ML && x.share >= FUNCTION_MIN_SHARE)
    lines.push(...new Set(funcs.map((x) => (P.region_functions as Record<string, string>)[x.region!])))
    if (!funcs.length) lines.push(P.region_unclear)
  }
  lines.push(P.region_note)
  return lines
}

type Topic = keyof PatientText['guide']['topics']

/** "How to read your result": static text and an illustration (public ISLES case, no mask), plus this result's own numbers when given. */
function ReadingGuide({ stats }: { stats?: Result['stats'] }) {
  const { lang } = useI18n()
  const f = useFormat()
  const G = (TEXT[lang] as PatientText).guide
  const dialog = useRef<HTMLDialogElement>(null)
  const [topic, setTopic] = useState<Topic>('mri')
  const yours = stats && (topic === 'volume' ? fill(G.yours_volume, { volume: f.num(stats.volume_ml, 1) })
    : topic === 'count' ? fill(G.yours_count, { count: stats.lesion_count }) : '')
  return (
    <>
      <button type="button" className="btn-small" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>{G.button}</button>
      <dialog ref={dialog} className="reading-guide" aria-labelledby="guide-title">
        <h2 id="guide-title">{G.title}</h2>
        <p className="muted small">{G.lead}</p>
        <figure>
          <div className="guide-pair">
            {(['dwi', 'adc'] as const).map((k) => (
              <div key={k}>
                <div className="guide-img">
                  <img src={`/guide/${k}.webp`} width={320} height={375} alt={fill(G.figure_alt, { kind: k.toUpperCase() })} />
                  <b className="rl rl-r" aria-hidden="true">R</b><b className="rl rl-l" aria-hidden="true">L</b>
                </div>
                <span>{G[`figure_${k}`]}</span>
              </div>
            ))}
          </div>
          <figcaption className="muted small">{G.credit} <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a> · <a href="https://doi.org/10.5281/zenodo.7153326" target="_blank" rel="noreferrer">Zenodo</a></figcaption>
        </figure>
        <div className="guide-topics">
          {(Object.keys(G.topics) as Topic[]).map((k) => (
            <button key={k} type="button" className="btn-small" aria-pressed={topic === k} aria-controls="guide-text" onClick={() => setTopic(k)}>{G.topics[k][0]}</button>
          ))}
        </div>
        <div id="guide-text" className="guide-text" aria-live="polite">
          <p>{G.topics[topic][1]}</p>
          {yours && <p><strong>{yours}</strong></p>}
        </div>
        <div className="row-actions">
          <Link to="/patient/learn">{G.learn} →</Link>
          <button type="button" className="btn-primary" onClick={() => dialog.current?.close()}>{G.close}</button>
        </div>
      </dialog>
    </>
  )
}

/** No answer from the server (offline, timed out): api() reports it as status 0. */
const offline = (e: unknown) => e instanceof ApiError && e.status === 0

export function PatientHome() {
  const { t } = useI18n()
  const f = useFormat()
  const [results, setResults] = useState<Result[] | null>(null)
  const [error, setError] = useState('')
  const errText = useErrorText()
  const load = () => {
    setError('')
    api<Result[]>('/me/results').then(setResults).catch((e) => setError(offline(e) ? t('errNetwork') : errText(e)))
  }
  useEffect(load, [])  // eslint-disable-line react-hooks/exhaustive-deps
  const card = (r: Result, latest = false) => (
    <Link key={r.case_id} className={latest ? 'result-card latest' : 'result-card'} to={`/patient/results/${r.case_id}`}>
      {/* Never show the approval date as the scan date (#45 review): a missing scan date says so. */}
      <strong>{r.study_date ? t('studyOn', { date: f.date(r.study_date) }) : t('noStudyDate')}</strong>
      <span className="muted small">{t('reviewedBy', { name: r.doctor_name, time: f.when(r.approved_at) })}</span>
      {latest && r.patient_note ? <span className="latest-note">{r.patient_note}</span> : r.patient_note && <span className="tag info">{t('hasNote')}</span>}
      <span className="go">{t('openResult')} →</span>
    </Link>
  )
  return (
    <section className="patient-page">
      <h1>{t('patientHome')}</h1>
      <p className="muted">{t('patientHomeHint')}</p>
      {!results ? (error ? <ErrorState message={error} onRetry={load} /> : <Loading />) : results.length === 0 ? (
        <div className="card empty-state">
          <p>{t('noApprovedResults')}</p>
          <div className="row-actions">
            <button type="button" className="btn-small" onClick={() => { setResults(null); load() }}>{t('reload')}</button>
            <Link className="btn-small" to="/patient/learn">{t('navLearn')} →</Link>
          </div>
        </div>
      ) : (
        <>
          {/* The API lists the newest approval first. */}
          <h2>{t('latestResult')}</h2>
          <div className="result-cards">{card(results[0], true)}</div>
          {results.length > 1 && (<><h2>{t('earlierResults')}</h2><div className="result-cards">{results.slice(1).map((r) => card(r))}</div></>)}
          <h2>{t('learnMore')}</h2>
          <div className="row-actions"><ReadingGuide /><Link className="btn-small" to="/patient/learn">{t('navLearn')} →</Link></div>
        </>
      )}
    </section>
  )
}

/** The doctor's note in full; a long one starts folded to a few lines with a button to read all of it. */
function DoctorNote({ text }: { text: string }) {
  const { t } = useI18n()
  const ref = useRef<HTMLParagraphElement>(null)
  const [open, setOpen] = useState(false)
  const [long, setLong] = useState(false)
  useLayoutEffect(() => { const el = ref.current; if (el && !open) setLong(el.scrollHeight > el.clientHeight + 1) }, [text, open])
  return (
    <>
      <p ref={ref} id="doctor-note" className={open ? 'note' : long ? 'note folded fade' : 'note folded'}>{text}</p>
      {long && <button type="button" className="btn-small" aria-expanded={open} aria-controls="doctor-note" onClick={() => setOpen(!open)}>{t(open ? 'noteLess' : 'noteMore')}</button>}
    </>
  )
}

export function PatientResult() {
  const { id = '' } = useParams()
  const { t, lang } = useI18n()
  const f = useFormat()
  const [r, setResult] = useState<Result | null>(null)
  const [error, setError] = useState('')  // 'gone': the API says this result is not (or no longer) available to this account
  const errText = useErrorText()
  const shown = useRef<string | null>(null)  // approved_at of what is on screen
  const load = () => {
    setError('')
    api<Result>(`/me/results/${id}`)
      .then((x) => { shown.current = x.approved_at; setResult(x) })
      .catch((e) => {
        if (e instanceof ApiError && e.status === 404) { shown.current = null; setResult(null); setError('gone') }  // drop the old note and picture too
        else setError(offline(e) ? t('errNetwork') : errText(e))
      })
  }
  useEffect(load, [id])  // eslint-disable-line react-hooks/exhaustive-deps
  // Ask the list (no audit entry) whether this approval still stands; reload only if it changed.
  const recheck = () => {
    if (document.visibilityState !== 'visible' || !shown.current) return
    api<Result[]>('/me/results')
      .then((list) => { setError(''); if (list.find((x) => x.case_id === id)?.approved_at !== shown.current) load() })
      .catch((e) => setError(offline(e) ? t('errNetwork') : errText(e)))  // keep what is shown, but say it may be out of date
  }
  // lang: re-register on a language switch, or the message keeps the old language
  useEffect(() => {
    document.addEventListener('visibilitychange', recheck)
    return () => document.removeEventListener('visibilitychange', recheck)
  }, [id, lang])  // eslint-disable-line react-hooks/exhaustive-deps

  const back = <p className="back-link"><Link to="/patient">← {t('patientHome')}</Link></p>
  if (!r) {
    if (!error) return <>{back}<Loading rows={5} /></>
    return (
      <section className="patient-page">
        {back}
        <div className="card empty-state" role="alert">
          <h1>{error === 'gone' ? t('resultGone') : error}</h1>
          {error === 'gone' && <p>{t('resultGoneHint')}</p>}
          <div className="row-actions">
            <Link className="btn-primary" to="/patient">{t('backToResults')}</Link>
            <button type="button" className="btn-small" onClick={load}>{t('retry')}</button>
          </div>
        </div>
      </section>
    )
  }
  const P = TEXT[lang] as PatientText
  const regions = regionLines(P, r)
  const list = (items: string[]) => <ul>{items.map((x) => <li key={x}>{x}</li>)}</ul>
  const more = (title: string, body: ReactNode) => <details><summary>{title}</summary>{body}</details>

  return (
    <section className="patient-result">
      {back}
      {error && (
        <p className="notice result-stale" role="status">
          {t('notLatest')} {error}{' '}
          <button type="button" className="btn-small" onClick={recheck}>{t('retry')}</button>
        </p>
      )}
      <div className="patient-grid">
        <header className="card patient-text result-head">
          <p className="muted small">{r.study_date ? t('studyOn', { date: f.date(r.study_date) }) : t('noStudyDate')}</p>
          <h1>{P.heading}</h1>
          <p className="approved">{t('reviewedBy', { name: r.doctor_name, time: f.when(r.approved_at) })}</p>
          <h2>{P.note_title}</h2>
          {r.patient_note ? <DoctorNote text={r.patient_note} /> : <p className="muted">{t('noNote')}</p>}
        </header>
        <div className="card patient-text result-summary">
          <h2>{P.summary_title}</h2>
          {list(summary(P, r, f.num))}
          {regions.length > 0 && (<><h2>{P.regions_title}</h2>{list(regions)}</>)}
          <p className="notice">{P.limits[0]}</p>
        </div>
        <div className="result-brain">
          <div className="brain-head"><h2>{P.brain_title}</h2><ReadingGuide stats={r.stats} /></div>
          <p className="muted small">{P.brain_hint}</p>
          <Suspense fallback={<p className="muted">{t('loading')}</p>}>
            <PatientBrain key={r.approved_at} caseId={r.case_id} side={r.stats.hemisphere} />
          </Suspense>
        </div>
        <div className="card patient-text result-more">
          <h2>{P.more_title}</h2>
          {more(P.what_title, <p>{P.what}</p>)}
          {more(P.limits_title, list(P.limits))}
          {more(P.questions_title, list(P.questions))}
          <p><Link to="/patient/learn" state={{ from: `/patient/results/${r.case_id}` }}>{t('navLearn')} →</Link></p>
        </div>
      </div>
    </section>
  )
}

export function PatientProfile() {
  const { t } = useI18n()
  const [me, setMe] = useState<Patient | null>(null)
  const [error, setError] = useState('')
  const fb = useFeedback()
  const errText = useErrorText()
  useEffect(() => { api<Patient>('/me/profile').then(setMe).catch((e) => setError(errText(e))) }, [])  // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <section className="patient-page">
      <h1>{t('profileTitle')}</h1>
      {error && <ErrorState message={error} />}
      {!me ? !error && <Loading /> : (
        <>
          <div className="card"><PatientInfo patient={me} /></div>
          <h2>{t('editInfo')}</h2>
          <p className="muted small">{t('contactHint')}</p>
          <PatientForm key={me.phone + String(me.email)} mode="contact" initial={me} submitLabel={t('save')}
            onSubmit={async (body) => {
              setMe(await api<Patient>('/me/profile', { method: 'PATCH', body: JSON.stringify(body) }))
              fb.toast(t('toastProfileSaved'))
            }} />
        </>
      )}
    </section>
  )
}
