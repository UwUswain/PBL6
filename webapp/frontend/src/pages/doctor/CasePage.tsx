import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'

import { api, ApiError, type CaseDetail, type MaskVersion, type ModelInfo, type Patient } from '../../lib/api'
import { MainMenu } from '../../components/AppShell'
import type { EditState, Modality } from '../../components/Viewer'
import { useAuth } from '../../lib/auth'
import { useI18n, type Key } from '../../lib/i18n'
import { effective, READING, type PanelKey } from '../../lib/workspace'
import { StatusTag, useFormat } from './common'
import Panel from './Panel'
import ResultPanel from './ResultPanel'
import StudyReport from './StudyReport'

// NiiVue is ~1 MB of JS: load it only when a study page opens.
const Viewer = lazy(() => import('../../components/Viewer'))
const SEQUENCES = ['dwi', 'adc', 'flair'] as const
const ACTIVE = ['queued', 'running']

export default function CasePage() {
  const { id = '' } = useParams()
  const { t, lang } = useI18n()
  const f = useFormat()
  const [c, setCase] = useState<CaseDetail | null>(null)
  const [models, setModels] = useState<ModelInfo[]>([])
  const [model, setModel] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [viewMask, setViewMask] = useState<string | null>(null)
  const [compareMask, setCompareMask] = useState<string | null>(null)
  const [edit, setEdit] = useState<EditState>('idle')
  const [report, setReport] = useState<{ image: string; radiological: boolean; patient: Patient } | null>(null)
  const { user } = useAuth()
  // Panels: what the doctor chose, plus a temporary state of the left one (never part of the choice).
  const [layout, setLayout] = useState(READING)
  const [tempLeft, setTempLeft] = useState<boolean | null>(null)
  const [front, setFront] = useState<PanelKey>('r')
  const [width, setWidth] = useState(() => window.innerWidth)
  const fell = useRef({ l: false, r: false })
  // Filled by the viewer, which owns the lesion list and the picture for the PDF.
  const [lesionSlot, setLesionSlot] = useState<HTMLElement | null>(null)
  const [pdfSlot, setPdfSlot] = useState<HTMLElement | null>(null)
  // Highest version the doctor has been shown; anything newer is announced, never switched to.
  const [seenNo, setSeenNo] = useState(0)
  const opened = useRef<'empty' | 'results' | null>(null)
  const [firstResult, setFirstResult] = useState(false)

  const load = useCallback(() => api<CaseDetail>(`/cases/${id}`).then((d) => {
    setCase(d)
    if (!d.masks.length) { opened.current = 'empty'; return }
    if (opened.current === 'results') return
    // Pin the version on screen when results are first seen: a later AI run must not replace it on its own.
    setFirstResult(opened.current === 'empty')
    opened.current = 'results'
    setViewMask(d.approval?.mask_version_id ?? d.masks[0].id)
    setSeenNo(d.masks[0].version_no)
  }), [id])

  useEffect(() => {
    const onResize = () => setWidth(window.innerWidth)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  useEffect(() => {
    load().catch((e) => setError(e.message))
    api<ModelInfo[]>('/models').then((ms) => {
      setModels(ms)
      setModel(ms.find((m) => m.is_default && m.available)?.name ?? ms.find((m) => m.available)?.name ?? '')
    })
  }, [load])

  const activeJob = c?.jobs.find((j) => ACTIVE.includes(j.state))
  useEffect(() => {  // poll while the worker has the job
    if (!activeJob) return
    const timer = setInterval(() => load(), 2000)
    return () => clearInterval(timer)
  }, [activeJob, load])

  async function act(key: string, fn: () => Promise<unknown>) {
    setBusy(key)
    setError('')
    try { await fn(); await load() } catch (e) { setError(e instanceof ApiError ? e.message : String(e)) } finally { setBusy(null) }
  }

  const upload = (seq: string, file: File) => act(`up-${seq}`, () => {
    const body = new FormData()
    body.append('file', file, file.name)
    return api(`/cases/${id}/volumes/${seq}`, { method: 'PUT', body })
  })

  const eff = effective(layout, width, tempLeft, fell.current)
  useEffect(() => { fell.current = { l: eff.l.fallback, r: eff.r.fallback } })

  function togglePanel(k: PanelKey) {
    setFront(k)
    if (k === 'l') {
      setTempLeft(null)
      if (tempLeft !== null && tempLeft !== layout.l.open) return  // undoing a temporary state is not a choice
    }
    setLayout({ ...layout, [k]: { ...layout[k], open: !layout[k].open } })
  }

  // An open overlay on the left covers DWI, where the drawing happens: close it once when an edit starts, restore it after.
  function onEditState(state: EditState) {
    setEdit(state)
    if (state === 'idle') setTempLeft((v) => (edit === 'idle' ? v : null))
    else if (edit === 'idle' && eff.l.open && eff.l.mode === 'overlay') setTempLeft(false)
  }

  if (!c) {
    return (
      <section className="case-page study">
        <header className="study-head"><MainMenu /><Link to="/doctor">← {t('navPatients')}</Link></header>
        <p className="study-empty muted" role="status">{error || t('loading')}</p>
      </section>
    )
  }
  const selectedModel = models.find((m) => m.name === model)
  const have = new Set(c.volumes.map((v) => v.modality))
  const missing = selectedModel?.required.filter((r) => !have.has(r as 'dwi')) ?? []
  const approvedMask = c.masks.find((m) => m.id === c.approval?.mask_version_id)
  const defaultMask = approvedMask?.id ?? c.masks[0]?.id ?? null
  const shownMask = viewMask ?? defaultMask
  const shown = c.masks.find((m) => m.id === shownMask)
  const compared = compareMask === shownMask ? null : compareMask
  const locked = edit !== 'idle'  // an open edit session pins the shown version
  const newest = c.masks[0]
  const fresh = newest && seenNo && newest.version_no > seenNo ? newest : null
  const failed = !activeJob && c.jobs[0]?.state === 'failed'
  const show = (m: MaskVersion) => { setViewMask(m.id); setSeenNo((n) => Math.max(n, m.version_no)); setFirstResult(false) }

  return (
    <section className="case-page study" style={{ '--l': eff.l.open && eff.l.mode === 'push' ? `${eff.l.w}px` : '0px', '--r': eff.r.open && eff.r.mode === 'push' ? `${eff.r.w}px` : '0px' } as React.CSSProperties}>
      <header className="study-head">
        <MainMenu />
        <Link to={`/doctor/patients/${c.patient_id}`} title={t('patientTitle', { code: c.patient_code })}>←</Link>
        <h1>{c.patient_code}</h1>
        <span className="muted study-meta" title={c.notes ?? undefined}>{[c.study_date && f.date(c.study_date), c.notes].filter(Boolean).join(' · ')}</span>
        <StatusTag status={c.status} />
        {shown && <span className={`tag ${approvedMask?.id === shown.id ? 'ok' : 'warn'}`}>{t('showingV', { v: shown.version_no })} · {t(approvedMask?.id === shown.id ? 'st_approved' : 'notApproved')}</span>}
        <span role="status" className="ai-chip">
          {activeJob ? <button type="button" className="btn-small" onClick={() => { if (!eff.l.open) togglePanel('l') }}><span className="dot pulse" />{t('aiRunning')}{activeJob.stage ? `: ${t(`stage_${activeJob.stage}` as Key)}` : ''}</button>
            : fresh ? <button type="button" className="btn-small new" disabled={locked} title={locked ? t('aiNewLocked') : undefined} onClick={() => show(fresh)}><span className="dot" />{t('aiNew', { v: fresh.version_no })}</button>
              : failed ? <button type="button" className="btn-small bad" onClick={() => { if (!eff.l.open) togglePanel('l') }}><span className="dot" />{t('aiFailed')}</button>
                : firstResult && shown ? <span className="tag ok">{t('aiFirst', { v: shown.version_no })}</span> : null}
        </span>
        <span className="push-right" />
        <div className="seg" role="group" aria-label="Panel">
          <button type="button" aria-pressed={eff.l.open} title={t('panelToggleTip')} onClick={() => togglePanel('l')}>{t('panelData')}</button>
          <button type="button" aria-pressed={eff.r.open} title={t('panelToggleTip')} onClick={() => togglePanel('r')}>{t('panelResults')}</button>
        </div>
      </header>
      {error && <p className="form-error study-error" role="alert">{error} <button type="button" className="link-btn" onClick={() => setError('')}>{t('close')}</button></p>}

      <Panel side="l" title={t('panelData')} state={eff.l} chosen={layout.l.mode} front={front === 'l'} onFront={() => setFront('l')}
        onMode={(mode) => setLayout({ ...layout, l: { ...layout.l, mode } })} onClose={() => togglePanel('l')}>
      <div className="panel-body">
      <div className="card">
        <h2>{t('stepImages')}</h2>
        {c.inputs_locked && <p className="muted small">{t('locked')}</p>}
        <div className="seq-grid">
          {SEQUENCES.map((seq) => {
            const v = c.volumes.find((x) => x.modality === seq)
            return (
              <div key={seq} className={`seq ${v ? 'has' : ''}`}>
                <strong>{seq.toUpperCase()}</strong>{seq === 'flair' && <span className="muted small"> ({t('optional')})</span>}
                <p className="muted small">{v ? `${v.shape.join('×')} · ${v.spacing_mm.map((s) => s.toFixed(1)).join('×')} mm` : '–'}</p>
                {!c.inputs_locked && (
                  <label className="btn-small file-btn">
                    {busy === `up-${seq}` ? t('uploading') : v ? t('replace') : t('upload')}
                    <input type="file" accept=".nii,.nii.gz,.gz" disabled={!!busy}
                      onChange={(e) => { const file = e.target.files?.[0]; if (file) upload(seq, file); e.target.value = '' }} />
                  </label>
                )}
              </div>
            )
          })}
        </div>
      </div>

      <div className="card">
        <h2>{t('stepRun')}</h2>
        <div className="run-row">
          <label className="grow">{t('model')}
            <select value={model} onChange={(e) => setModel(e.target.value)} disabled={!!activeJob}>
              {models.map((m) => (
                <option key={m.name} value={m.name} disabled={!m.available}>{m.label}{m.available ? '' : ` — ${t('modelUnavailable')}`}</option>
              ))}
            </select>
          </label>
          <button className={c.masks.length ? 'btn-small' : 'btn-primary'} disabled={!model || !!activeJob || missing.length > 0 || !!c.approval || busy === 'run' || locked}
            onClick={() => act('run', () => api(`/cases/${id}/jobs`, { method: 'POST', body: JSON.stringify({ model_name: model }) }))}>
            {t('run')}
          </button>
        </div>
        {selectedModel?.info?.note?.[lang] && <p className="notice small">{selectedModel.info.note[lang]}</p>}
        {missing.length > 0 && <p className="muted small">{missing.map((m) => m.toUpperCase()).join(', ')} ?</p>}
        {c.jobs.slice(0, 3).map((j) => (
          <div key={j.id} className={`job job-${j.state}`} role={ACTIVE.includes(j.state) ? 'status' : undefined}>
            <strong>{t(`job_${j.state}` as Key)}</strong>
            {j.stage && ` · ${t(`stage_${j.stage}` as Key)}`} · {j.model_name} · {f.time(j.created_at)}
            {j.started_at && j.finished_at && ` · ${f.num((Date.parse(j.finished_at) - Date.parse(j.started_at)) / 1000, 1)} s`}
            {j.error && <span className="form-error"> · {j.error}</span>}
            {j.state === 'queued' && (
              <button className="btn-small" onClick={() => act('cancel', () => api(`/jobs/${j.id}/cancel`, { method: 'POST' }))}>{t('cancel')}</button>
            )}
            {j.state === 'running' && <progress aria-hidden="true" />}
          </div>
        ))}
      </div>
      </div>
      </Panel>

      {c.volumes.length > 0 && user ? (
        <Suspense fallback={<p className="study-empty muted" role="status">{t('loading')}</p>}>
          {/* The key changes only when an image is uploaded or replaced (impossible once the AI has run): the viewer caches images. */}
          <Viewer key={c.volumes.map((v) => v.uploaded_at).join()} caseId={c.id} userId={user.id} lesionSlot={lesionSlot} pdfSlot={pdfSlot}
            modalities={c.volumes.map((v) => v.modality as Modality)} maskId={shownMask} lesionCount={shown?.stats.pending ? undefined : shown?.stats.lesion_count} compareId={compared}
            editable={!c.approval && !activeJob && c.masks.length > 0}
            onEditSaved={(saved) => { show(saved); setCompareMask(null); load() }}
            onEditStateChange={onEditState} maskLabel={shown ? `v${shown.version_no}` : undefined}
            onReport={shown && !shown.stats.pending ? (image, radiological) => act('report', async () => setReport({ image, radiological, patient: await api<Patient>(`/patients/${c.patient_id}`) })) : undefined} />
        </Suspense>
      ) : <p className="study-empty muted">{t('uploadFirst')}</p>}

      <Panel side="r" title={t('panelResults')} state={eff.r} chosen={layout.r.mode} front={front === 'r'} onFront={() => setFront('r')}
        onMode={(mode) => setLayout({ ...layout, r: { ...layout.r, mode } })} onClose={() => togglePanel('r')}>
        <ResultPanel c={c} shown={shown} approvedMask={approvedMask} defaultMask={defaultMask} compared={compared} locked={locked} busy={!!busy || !!activeJob}
          fresh={!!fresh} onShow={show} onCompare={setCompareMask} onAct={act} lesionSlot={setLesionSlot} pdfSlot={setPdfSlot} />
      </Panel>
      {report && shown && (
        <StudyReport study={c} mask={shown} patient={report.patient} image={report.image} radiological={report.radiological} onDone={() => setReport(null)} />
      )}
    </section>
  )
}
