import { useEffect, useRef } from 'react'

import { PatientInfo } from '../../components/PatientForm'
import Qr from '../../components/Qr'
import { publicLink } from '../../lib/publicUrl'
import type { CaseDetail, MaskVersion, Patient } from '../../lib/api'
import { useI18n, type Key } from '../../lib/i18n'
import { showCode } from '../../lib/patient'
import { atlasFitOk, RegionTable, useFormat } from './common'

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
  // The portal's home page (landing, or the signed-in user's own page); never a case id, username or password.
  const portalUrl = publicLink('/', import.meta.env.VITE_PUBLIC_URL, window.location.origin)
  return (
    <article className="print-report">
      <h1>{t('reportTitle')}</h1>
      <p>{showCode(patient.code)} · {t('studyDate')}: {f.date(study.study_date)} · {t('reportPrinted', { time: f.time(new Date().toISOString()) })}</p>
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
      {approved && portalUrl && (
        <section className="report-qr">
          <Qr text={portalUrl} />
          <div>
            <h2>{t('reportQrTitle')}</h2>
            <p>{t('reportQrText')}</p>
            <p className="report-qr-url"><a href={portalUrl}>{portalUrl}</a></p>
          </div>
        </section>
      )}
      <p className="small muted report-tech">{t('reportTechId', { model: mask.model_name ?? '–', id: mask.id })}</p>
    </article>
  )
}
