import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'

import { api, type CaseDetail, type MaskVersion, type ModelInfo, type Patient, type Region } from '../../lib/api'
import { MainMenu } from '../../components/AppShell'
import type { EditState, Modality } from '../../components/Viewer'
import { useAuth } from '../../lib/auth'
import { useErrorText } from '../../lib/errors'
import { useI18n, type Key } from '../../lib/i18n'
import { clampWidth, effective, parseWorkspace, type PanelKey, type PanelLayout, type Workspace } from '../../lib/workspace'
import { showCode } from '../../lib/patient'
import { StatusTag, useFormat } from './common'
import DataPanel from './DataPanel'
import Panel from './Panel'
import ResultPanel from './ResultPanel'
import StudyReport from './StudyReport'
import WorkspaceMenu from './WorkspaceMenu'

// NiiVue is ~1 MB of JS: load it only when a study page opens.
const Viewer = lazy(() => import('../../components/Viewer'))
const ACTIVE = ['queued', 'running']

export default function CasePage() {
  const { id = '' } = useParams()
  const { t } = useI18n()
  const f = useFormat()
  const errText = useErrorText()
  const [c, setCase] = useState<CaseDetail | null>(null)
  const [models, setModels] = useState<ModelInfo[]>([])
  const [model, setModel] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [viewMask, setViewMask] = useState<string | null>(null)
  const [compareMask, setCompareMask] = useState<string | null>(null)
  const [edit, setEdit] = useState<EditState>('idle')
  const [report, setReport] = useState<{ image: string; radiological: boolean; mask: MaskVersion; patient: Patient } | null>(null)  // mask: the version the picture was taken from
  const { user } = useAuth()
  // Panels: what the doctor chose, plus a temporary state of the left one (never part of the choice).
  const wsKey = `workspace:${user?.id}`
  const [ws, setWs] = useState(() => { try { return parseWorkspace(localStorage.getItem(wsKey)) } catch { return parseWorkspace(null) } })
  const [drag, setDrag] = useState<{ k: PanelKey; patch: Partial<PanelLayout> } | null>(null)  // a panel being dragged; saved on release
  const [tempLeft, setTempLeft] = useState<boolean | null>(null)
  const [front, setFront] = useState<PanelKey>('r')
  const [width, setWidth] = useState(() => window.innerWidth)
  const fell = useRef({ l: false, r: false })
  // Filled by the viewer, which owns the lesion list and the picture for the PDF.
  const [lesionSlot, setLesionSlot] = useState<HTMLElement | null>(null)
  const [locateRegion, setLocateRegion] = useState<((r: Region) => void) | null>(null)  // from the viewer, for the atlas tab
  const onRegionLocator = useCallback((go: ((r: Region) => void) | null) => setLocateRegion(() => go), [])
  const [shownRegion, setShownRegion] = useState<string | null>(null)  // regionKey of the outlined region, for the atlas tab
  const [pdfSlot, setPdfSlot] = useState<HTMLElement | null>(null)
  const [atlasSlot, setAtlasSlot] = useState<HTMLElement | null>(null)
  // Highest version the doctor has been shown; anything newer is announced, never switched to.
  const [seenNo, setSeenNo] = useState(0)
  const opened = useRef<'empty' | 'results' | null>(null)
  const [firstResult, setFirstResult] = useState(false)

  const load = useCallback(() => api<CaseDetail>(`/cases/${id}`).then((d) => {
    setCase(d)
    if (!d.masks.length) {
      // No result yet: everything to do is in the left panel. Open it once, without touching the saved layout.
      if (!opened.current) setTempLeft(true)
      opened.current = 'empty'
      return
    }
    if (opened.current === 'results') return
    // Pin the version on screen when results are first seen: a later AI run must not replace it on its own.
    setFirstResult(opened.current === 'empty')
    setTempLeft(null)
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
    load().catch((e) => setError(errText(e)))
    api<ModelInfo[]>('/models').then((ms) => {
      setModels(ms)
      setModel(ms.find((m) => m.is_default && m.available)?.name ?? ms.find((m) => m.available)?.name ?? '')
    })
  }, [load])  // eslint-disable-line react-hooks/exhaustive-deps -- errText changes every render; the message is made once

  const modelLabel = (id: string | null) => models.find((m) => m.name === id)?.label ?? id ?? ''  // the ID stays in tooltips and the PDF
  const activeJob = c?.jobs.find((j) => ACTIVE.includes(j.state))
  useEffect(() => {  // poll while the worker has the job
    if (!activeJob) return
    const timer = setInterval(() => load(), 2000)
    return () => clearInterval(timer)
  }, [activeJob, load])

  async function act(key: string, fn: () => Promise<unknown>) {
    setBusy(key)
    setError('')
    try { await fn(); await load() } catch (e) { setError(errText(e)) } finally { setBusy(null) }
  }

  const saveWs = (next: Workspace) => {
    setWs(next)
    try { localStorage.setItem(wsKey, JSON.stringify(next)) } catch { /* not persisted */ }
  }
  const setPanel = (k: PanelKey, patch: Partial<PanelLayout>) => saveWs({ ...ws, current: { ...ws.current, [k]: { ...ws.current[k], ...patch } } })
  function dragPanel(k: PanelKey, raw: Partial<PanelLayout>, done: boolean) {
    const patch = raw.w === undefined ? raw : { ...raw, w: clampWidth(k, raw.w, width) }
    setDrag(done ? null : { k, patch })
    if (done) setPanel(k, patch)
  }
  const layout = ws.current
  const eff = effective(drag ? { ...layout, [drag.k]: { ...layout[drag.k], ...drag.patch } } : layout, width, tempLeft, fell.current)
  useEffect(() => { fell.current = { l: eff.l.fallback, r: eff.r.fallback } })

  function togglePanel(k: PanelKey) {
    setFront(k)
    if (k === 'l') {
      setTempLeft(null)
      if (tempLeft !== null && tempLeft !== layout.l.open) return  // undoing a temporary state is not a choice
    }
    setPanel(k, { open: !layout[k].open })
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
  // "View" on a new result (#39): end the comparison and bring the results up, in the panel's saved mode, size and place.
  const showNew = (m: MaskVersion) => { show(m); setCompareMask(null); setFront('r'); if (!layout.r.open) setPanel('r', { open: true }) }
  const versionName = (m?: MaskVersion) => (m ? `v${m.version_no} · ${m.source === 'ai' ? modelLabel(m.model_name) : t('srcDoctorShort')}` : '')

  return (
    <section className="case-page study" style={{ '--l': eff.l.open && eff.l.mode === 'push' ? `${eff.l.w}px` : '0px', '--r': eff.r.open && eff.r.mode === 'push' ? `${eff.r.w}px` : '0px' } as React.CSSProperties}>
      <header className="study-head">
        <MainMenu />
        <Link to={`/doctor/patients/${c.patient_id}`} title={t('patientTitle', { code: showCode(c.patient_code) })}>←</Link>
        <h1>{showCode(c.patient_code)}</h1>
        <span className="muted study-meta" title={c.notes ?? undefined}>{[c.study_date && f.date(c.study_date), c.notes].filter(Boolean).join(' · ')}</span>
        <StatusTag status={c.status} />
        {shown && <span className={`tag ${approvedMask?.id === shown.id ? 'ok' : 'warn'}`}>{t('showingV', { v: shown.version_no })} · {t(approvedMask?.id === shown.id ? 'st_approved' : 'notApproved')}</span>}
        <span role="status" className="ai-chip">
          {activeJob ? <button type="button" className="btn-small" onClick={() => { if (!eff.l.open) togglePanel('l') }}><span className="dot pulse" />{t('aiRunning')}{activeJob.stage ? `: ${t(`stage_${activeJob.stage}` as Key)}` : ''}</button>
            : fresh ? <button type="button" className="btn-small new" disabled={locked} title={locked ? t('aiNewLocked') : undefined} onClick={() => showNew(fresh)}><span className="dot" />{t('aiNew', { v: fresh.version_no })}</button>
              : failed ? <button type="button" className="btn-small bad" onClick={() => { if (!eff.l.open) togglePanel('l') }}><span className="dot" />{t('aiFailed')}</button>
                : firstResult && shown ? <span className="tag ok">{t('aiFirst', { v: shown.version_no })}</span> : null}
        </span>
        <span className="push-right" />
        <WorkspaceMenu ws={ws} onChange={(next) => { saveWs(next); setTempLeft(null) }} />
        <div className="seg" role="group" aria-label="Panel">
          <button type="button" aria-pressed={eff.l.open} title={t('panelToggleTip')} onClick={() => togglePanel('l')}>{t('panelData')}</button>
          <button type="button" aria-pressed={eff.r.open} title={t('panelToggleTip')} onClick={() => togglePanel('r')}>{t('panelResults')}</button>
        </div>
      </header>
      {error && <p className="form-error study-error" role="alert">{error} <button type="button" className="link-btn" onClick={() => setError('')}>{t('close')}</button></p>}

      <Panel side="l" title={t('panelData')} state={eff.l} chosen={layout.l.mode} front={front === 'l'} onFront={() => setFront('l')}
        onMode={(mode) => setPanel('l', { mode })} onDrag={(patch, done) => dragPanel('l', patch, done)} onClose={() => togglePanel('l')}>
        <DataPanel c={c} models={models} modelLabel={modelLabel} model={model} onModel={setModel} locked={locked} busy={busy} onAct={act} />
      </Panel>

      {c.volumes.length > 0 && user ? (
        <Suspense fallback={<p className="study-empty muted" role="status">{t('loading')}</p>}>
          {/* The key changes only when an image is uploaded or replaced (impossible once the AI has run): the viewer caches images. */}
          <Viewer key={c.volumes.map((v) => v.uploaded_at).join()} caseId={c.id} userId={user.id} lesionSlot={lesionSlot} pdfSlot={pdfSlot} atlasSlot={atlasSlot}
            modalities={c.volumes.map((v) => v.modality as Modality)} maskId={shownMask} lesionCount={shown?.stats.pending ? undefined : shown?.stats.lesion_count} compareId={compared} compareNames={[versionName(shown), versionName(c.masks.find((m) => m.id === compared))]}
            editable={!c.approval && !activeJob && c.masks.length > 0}
            onEditSaved={(saved) => { show(saved); setCompareMask(null); load() }}
            onEditStateChange={onEditState} maskLabel={shown ? `v${shown.version_no}` : undefined} lastVersion={c.masks[0]?.version_no}
            stats={shown?.stats} onRegionLocator={onRegionLocator} onRegionShown={setShownRegion}
            onReport={shown && !shown.stats.pending ? (image, radiological) => act('report', async () => setReport({ image, radiological, mask: shown, patient: await api<Patient>(`/patients/${c.patient_id}`) })) : undefined} />
        </Suspense>
      ) : <p className="study-empty muted">{t('uploadFirst')}</p>}

      <Panel side="r" title={t('panelResults')} state={eff.r} chosen={layout.r.mode} front={front === 'r'} onFront={() => setFront('r')}
        onMode={(mode) => setPanel('r', { mode })} onDrag={(patch, done) => dragPanel('r', patch, done)} onClose={() => togglePanel('r')}>
        <ResultPanel c={c} modelLabel={modelLabel} shown={shown} approvedMask={approvedMask} defaultMask={defaultMask} compared={compared} locked={locked} busy={!!busy || !!activeJob}
          fresh={!!fresh} onShow={show} onCompare={setCompareMask} onAct={act} lesionSlot={setLesionSlot} pdfSlot={setPdfSlot} atlasSlot={setAtlasSlot} onLocateRegion={locateRegion ?? undefined} shownRegion={shownRegion} />
      </Panel>
      {report && (
        <StudyReport study={c} modelLabel={modelLabel} mask={report.mask} patient={report.patient} image={report.image} radiological={report.radiological} onDone={() => setReport(null)} />
      )}
    </section>
  )
}
