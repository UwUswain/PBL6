import { useState } from 'react'

import { api, downloadFile, type CaseDetail, type MaskVersion, type Region } from '../../lib/api'
import { topRegions } from '../../lib/atlas'
import { useI18n, type Key } from '../../lib/i18n'
import AtlasPanel from './AtlasPanel'
import { useFormat } from './common'

const TABS = ['lesions', 'versions', 'atlas'] as const

/** Result of the version on screen: a fixed summary, three tabs, and approval always in reach at the bottom. */
export default function ResultPanel({ c, modelLabel, shown, approvedMask, defaultMask, compared, locked, busy, fresh, onShow, onCompare, onAct, lesionSlot, pdfSlot, atlasSlot, onLocateRegion, shownRegion }: {
  c: CaseDetail
  modelLabel: (id: string | null) => string
  shown?: MaskVersion
  approvedMask?: MaskVersion
  defaultMask: string | null
  compared: string | null
  /** An open edit session pins the version. */
  locked: boolean
  busy: boolean
  /** A newer version than any the doctor has been shown. */
  fresh: boolean
  onShow: (m: MaskVersion) => void
  onCompare: (id: string | null) => void
  onAct: (key: string, fn: () => Promise<unknown>) => void
  /** The viewer portals its lesion list and the PDF button here. */
  lesionSlot: (el: HTMLElement | null) => void
  pdfSlot: (el: HTMLElement | null) => void
  /** The viewer portals the atlas opacity slider here. */
  atlasSlot?: (el: HTMLElement | null) => void
  /** From the viewer once the region map matches the shown version: jump into a region's part of the mask. */
  onLocateRegion?: (r: Region) => void
  /** regionKey of the region outlined in the viewer. */
  shownRegion?: string | null
}) {
  const { t } = useI18n()
  const f = useFormat()
  const [tab, setTab] = useState<(typeof TABS)[number]>('lesions')
  const [approval, setApproval] = useState({ note: '', show: true, open: false })
  const [allVersions, setAllVersions] = useState(false)
  if (!c.masks.length) return <p className="panel-body muted">{t('noResults')}</p>
  const s = shown?.stats
  const isApproved = !!shown && shown.id === approvedMask?.id
  const home = c.masks.find((m) => m.id === defaultMask)

  return (
    <>
      {shown && s && (
        <div className="summary">
          <p className="summary-top">
            <strong>v{shown.version_no}</strong>
            <span className={`tag src-${shown.source}`}>{shown.source === 'ai' ? t('srcAi') : t('srcDoctor')}</span>
            <span className={`tag ${isApproved ? 'ok' : 'warn'}`}>{isApproved ? `✓ ${t('st_approved')}` : t('notApproved')}</span>
          </p>
          {s.pending ? <p className="muted">{t('pendingStats')}</p> : (
            <dl className="summary-nums">
              <div><dd>{f.num(s.volume_ml)} mL</dd><dt>{t('volumeTotal')}</dt></div>
              <div><dd>{s.lesion_count}</dd><dt title={t('lesionsTip')}>{t('lesions')}</dt></div>
              <div><dd>{t(`hemi_${s.hemisphere}` as Key)}</dd><dt title={t('hemisphereTip')}>{t('hemisphere')}</dt></div>
            </dl>
          )}
          {!s.pending && s.lesion_count === 0 && <p className="notice small" role="status">{t('noLesion')}</p>}
          {approvedMask && !isApproved && <p className="small warn">{t('viewingOther', { v: shown.version_no })}</p>}
          {locked && <p className="small warn" role="status">{t('lockedWhileEditing')}</p>}
        </div>
      )}

      <div className="tabs" role="tablist" aria-label={t('panelResults')}>
        {TABS.map((k) => (
          <button key={k} type="button" role="tab" id={`tab-${k}`} aria-controls={`panel-${k}`} aria-selected={tab === k} onClick={() => setTab(k)}>
            {t(`tab_${k}`)}{k === 'versions' && ` (${c.masks.length})${fresh ? ' •' : ''}`}
          </button>
        ))}
      </div>
      {/* Hidden, not unmounted: the viewer fills the first tab. */}
      <div className="panel-body" role="tabpanel" id="panel-lesions" aria-labelledby="tab-lesions" hidden={tab !== 'lesions'}>
        {s && !s.pending && !locked && s.lesion_count > 0 && s.left_ml != null && s.right_ml != null && (
          <p className="lesion-lr small" title={t('lesionLRTip')}>{t('lesionLR', { r: f.num(s.right_ml), l: f.num(s.left_ml) })}</p>
        )}
        <div ref={lesionSlot} />
        {locked && <p className="muted">{t('lesionsWhileEditing')}</p>}
      </div>
      <div className="panel-body" role="tabpanel" id="panel-versions" aria-labelledby="tab-versions" hidden={tab !== 'versions'}>
        {shown?.id !== defaultMask && home && (
          <button type="button" className="link-btn" disabled={locked} onClick={() => onShow(home)}>↺ {t('backToDefault', { v: home.version_no })}</button>
        )}
        <ul className="results">
          {c.masks.filter((m, i) => allVersions || i < 4 || m.id === shown?.id).map((m) => (
            <ResultItem key={m.id} m={m} modelLabel={modelLabel} shown={m.id === shown?.id} approved={m.id === approvedMask?.id}
              others={c.masks.filter((o) => o.id !== m.id)} compared={compared} locked={locked}
              onView={() => onShow(m)} onCompare={onCompare} />
          ))}
        </ul>
        {c.masks.length > 4 && (
          <button type="button" className="link-btn" onClick={() => setAllVersions((v) => !v)}>{allVersions ? t('showLess') : t('olderVersions', { n: c.masks.length - 4 })}</button>
        )}
      </div>
      <div className="panel-body" role="tabpanel" id="panel-atlas" aria-labelledby="tab-atlas" hidden={tab !== 'atlas'}>
        {s?.regions ? <AtlasPanel stats={s} onLocate={onLocateRegion} active={shownRegion} opacitySlot={atlasSlot} /> : <p className="muted">{t(s?.pending ? 'pendingStats' : 'noRegions')}</p>}
      </div>

      <footer className="panel-foot">
        {c.approval ? (
          <div className="foot-note">
            <strong>✓ {t('approvedAt', { v: approvedMask?.version_no ?? '?', time: f.time(c.approval.approved_at) })}</strong>
            {c.approval.patient_note && <p className="small">“{c.approval.patient_note}”</p>}
          </div>
        ) : approval.open && shown && (
          <div className="foot-note" onKeyDown={(e) => { if (e.key === 'Escape') setApproval({ ...approval, open: false }) }}>
            <label>{t('patientNote')}
              <textarea autoFocus rows={3} maxLength={2000} value={approval.note} onChange={(e) => setApproval({ ...approval, note: e.target.value })} />
            </label>
            <label className="check">
              <input type="checkbox" checked={approval.show} onChange={(e) => setApproval({ ...approval, show: e.target.checked })} /> {t('showFunctions')}
            </label>
          </div>
        )}
        {c.approval ? (
          <button type="button" className="btn-small" disabled={busy || locked} onClick={() => onAct('unapprove', () => api(`/cases/${c.id}/unapprove`, { method: 'POST' }))}>{t('unapprove')}</button>
        ) : shown && !approval.open ? (
          <button type="button" className="btn-primary" disabled={!!s?.pending || busy || locked} onClick={() => setApproval({ ...approval, open: true })}>✓ {t('approveV', { v: shown.version_no })}</button>
        ) : shown && (
          <>
            <button type="button" className="btn-primary" disabled={!!s?.pending || busy || locked}
              onClick={() => onAct('approve', async () => {
                await api(`/cases/${c.id}/approve`, { method: 'POST', body: JSON.stringify({ mask_version_id: shown.id, patient_note: approval.note || null, show_functions: approval.show }) })
                setApproval({ note: '', show: true, open: false })
              })}>
              {t('confirmApprove', { v: shown.version_no })}
            </button>
            <button type="button" className="btn-small" onClick={() => setApproval({ ...approval, open: false })}>{t('cancel')}</button>
          </>
        )}
        <span ref={pdfSlot} />
      </footer>
    </>
  )
}

function ResultItem({ m, modelLabel, shown, approved, others, compared, locked, onView, onCompare }: {
  m: MaskVersion; modelLabel: (id: string | null) => string; shown: boolean; approved: boolean; others: MaskVersion[]; compared: string | null; locked: boolean; onView: () => void; onCompare: (id: string | null) => void
}) {
  const { t } = useI18n()
  const f = useFormat()
  const { top, fit } = topRegions(m.stats)
  const src = (x: MaskVersion) => (x.source === 'ai' ? t('srcAi') : t('srcDoctorShort'))
  return (
    <li className={`result ${shown ? 'shown' : ''}`}>
      <button type="button" className="result-row" onClick={onView} aria-pressed={shown} disabled={locked}>
        <span className="dot" aria-hidden="true" />
        <strong>v{m.version_no}</strong>
        <span className={`tag src-${m.source}`}>{src(m)}</span>
        <span className="result-sum">
          {m.stats.pending ? t('pendingStats') : <><b>{f.num(m.stats.volume_ml)}</b> mL · {t('lesionsN', { n: m.stats.lesion_count })} · {t(`hemi_${m.stats.hemisphere}` as Key)}</>}
        </span>
        {approved && <span className="ok" title={t('st_approved')}>✓<span className="sr-only">{t('st_approved')}</span></span>}
      </button>
      {shown && (
        <div className="result-detail small">
          <span>{m.source === 'ai' ? <>{t('srcAi')} · <span title={m.model_name ?? undefined}>{modelLabel(m.model_name)}</span></> : t('srcDoctor')} · {f.time(m.created_at)}</span>
          {m.note && <span>“{m.note}”</span>}
          {top.length > 0 && <span title={t('topRegionsTip')}>{top.map((r) => `${f.region(r)} ${Math.round(r.share * 100)}%`).join(', ')}
            {fit !== 'ok' && <> <span className="tag warn">{t(fit === 'low' ? 'regionFitLow' : 'regionFitMissing')}</span></>}</span>}
          <div className="row-actions">
            {others.length > 0 && (
              <label>{t('compareWith')}
                <select value={compared ?? ''} onChange={(e) => onCompare(e.target.value || null)} disabled={locked}>
                  <option value="">—</option>
                  {others.map((o) => <option key={o.id} value={o.id}>v{o.version_no} · {src(o)}</option>)}
                </select>
              </label>
            )}
            <button className="btn-small" onClick={() => downloadFile(`/masks/${m.id}/file`, `mask_v${m.version_no}.nii.gz`)}>{t('download')}</button>
          </div>
        </div>
      )}
    </li>
  )
}
