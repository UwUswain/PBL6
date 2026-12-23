import { useEffect, useRef } from 'react'
import qrcode from 'qrcode-generator'

import { PatientInfo } from '../../components/PatientForm'
import type { CaseDetail, MaskVersion, Patient } from '../../lib/api'
import { useI18n, type Key } from '../../lib/i18n'
import { atlasFitOk, RegionTable, useFormat } from './common'

/** Sign-in page for the QR code. Set at build time (PUBLIC_URL in deploy/.env.public); a local build has none,
 *  and a plain-http, IP or single-label address is refused, so a printed report never sends a patient to localhost. */
const LOGIN_URL = (() => {
  try {
    const u = new URL('/login', import.meta.env.VITE_PUBLIC_URL)
    return u.protocol === 'https:' && u.hostname.includes('.') && !/^[\d.]+$|^\[/.test(u.hostname) ? u.href : null
  } catch { return null }
})()

/** Black on white with the 4-module quiet zone the standard asks for. */
function Qr({ text }: { text: string }) {
  const q = qrcode(0, 'M')
  q.addData(text)
  q.make()
  const n = q.getModuleCount()
  let d = ''
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + 4} ${r + 4}h1v1h-1z`
  return (
    <svg viewBox={`0 0 ${n + 8} ${n + 8}`} shapeRendering="crispEdges" aria-hidden="true">
      <rect width={n + 8} height={n + 8} fill="#fff" /><path d={d} fill="#000" />
    </svg>
  )
}

/** Hidden on screen; opens the print dialog ("Save as PDF") as soon as the picture is decoded. */
export default function StudyReport({ study, modelLabel, mask, patient, image, radiological, onDone }: {
  study: CaseDetail
  modelLabel: (id: string | null) => string
  mask: MaskVersion
  patient: Patient
  image: string
  radiological: boolean
  onDone: () => void
}) {
  const { t } = useI18n()
  const f = useFormat()
  const img = useRef<HTMLImageElement>(null)
  useEffect(() => {
    let cancelled = false
    img.current!.decode().catch(() => undefined).then(() => {
      if (cancelled) return
      window.print()
      onDone()
    })
    return () => { cancelled = true }
  }, [])  // eslint-disable-line react-hooks/exhaustive-deps

  const approved = study.approval?.mask_version_id === mask.id ? study.approval : null
  const s = mask.stats
  const v = mask.version_no
  const approvedTime = approved && f.time(approved.approved_at)
  return (
    <article className="print-report">
      <h1>{t('reportTitle')}</h1>
      <p>{patient.code} · {t('studyDate')}: {f.date(study.study_date)} · {t('reportPrinted', { time: f.time(new Date().toISOString()) })}</p>
      <p className="print-warn"><strong>{approved
        ? (approved.approved_by_name ? t('reportApprovedBy', { v, name: approved.approved_by_name, time: approvedTime! }) : t('approvedAt', { v, time: approvedTime! }))
        : t('reportDraft')}</strong><br />{t('aiDisclaimer')}</p>
      <h2>{t('personalInfo')}</h2>
      <PatientInfo patient={patient} />
      <h2>{t('reportResults')}</h2>
      <table className="report-facts">
        <tbody>
          <tr><td>{t('reportMethod')}</td><td>{mask.source === 'ai' ? t('reportMethodAi', { model: modelLabel(mask.model_name) }) : `${t('reportMethodDoctor')}${mask.note ? ` · ${mask.note}` : ''}`}</td></tr>
          <tr><td>{t('reportVersion')}</td><td>{t(approved ? 'reportVersionApproved' : 'reportVersionDraft', { v })}</td></tr>
          <tr><td>{t('volume')}</td><td>{f.num(s.volume_ml)} mL</td></tr>
          <tr><td>{t('lesions')}</td><td>{s.lesion_count}{s.lesion_count === 0 && ` · ${t('noLesion')}`}</td></tr>
          <tr><td>{t('hemisphere')}</td><td>{t(`hemi_${s.hemisphere}` as Key)}</td></tr>
        </tbody>
      </table>
      <figure className="report-figure">
        <img ref={img} src={image} alt={t('viewerTitle')} />
        <figcaption className="small">{t('reportImageNote', { v })} {t(radiological ? 'reportConvention' : 'reportConventionNeuro')}</figcaption>
      </figure>
      {s.regions && <><h2>{t('regionsTop')}</h2>{atlasFitOk(s)
        ? <><RegionTable stats={s} /><p className="small">{t('reportRounding')}</p></>
        : <p className="small">{t('reportRegionsHidden')}</p>}</>}
      {approved?.patient_note && <><h2>{t('reportPatientNote')}</h2><p>{approved.patient_note}</p></>}
      <section className="report-sign">
        <h2>{t('reportComments')}</h2>
        <div className="report-lines" aria-hidden="true"><span /><span /><span /></div>
        <h2>{t('reportSignTitle')}</h2>
        {approved ? (
          <dl className="report-signature">
            <div><dt>{t('reportApprover')}</dt><dd>{approved.approved_by_name || '–'}</dd></div>
            <div><dt>{t('reportApprovedTime')}</dt><dd>{approvedTime}</dd></div>
            <div className="report-sign-box"><dt>{t('reportSignHere')}</dt><dd /></div>
          </dl>
        ) : <p>{t('reportSignDraft')}</p>}
      </section>
      {approved && LOGIN_URL && (
        <section className="report-qr">
          <Qr text={LOGIN_URL} />
          <div>
            <h2>{t('reportQrTitle')}</h2>
            <p>{t('reportQrText')}</p>
            <p className="report-qr-url"><a href={LOGIN_URL}>{LOGIN_URL}</a></p>
          </div>
        </section>
      )}
      <p className="small muted report-tech">{t('reportTechId', { model: mask.model_name ?? '–', id: mask.id })}</p>
    </article>
  )
}
