import { useEffect, useRef } from 'react'

import { PatientInfo } from '../../components/PatientForm'
import type { CaseDetail, MaskVersion, Patient } from '../../lib/api'
import { useI18n, type Key } from '../../lib/i18n'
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
  return (
    <article className="print-report">
      <h1>{t('reportTitle')}</h1>
      <p>{patient.code} · {t('studyDate')}: {f.date(study.study_date)} · {t('reportPrinted', { time: f.time(new Date().toISOString()) })}</p>
      <p className="print-warn"><strong>{approved ? t('approvedAt', { v: mask.version_no, time: f.time(approved.approved_at) }) : t('reportDraft')}</strong><br />{t('aiDisclaimer')}</p>
      <h2>{t('personalInfo')}</h2>
      <PatientInfo patient={patient} />
      <h2>{t('reportResults')}</h2>
      <table>
        <tbody>
          <tr><td>{t('source')}</td><td>v{mask.version_no} · {mask.source === 'ai' ? `${t('srcAi')} · ${modelLabel(mask.model_name)} (${mask.model_name})` : t('srcDoctor')}</td></tr>
          <tr><td>{t('volume')}</td><td>{f.num(s.volume_ml)} mL</td></tr>
          <tr><td>{t('lesions')}</td><td>{s.lesion_count}{s.lesion_count === 0 && ` · ${t('noLesion')}`}</td></tr>
          <tr><td>{t('hemisphere')}</td><td>{t(`hemi_${s.hemisphere}` as Key)}</td></tr>
        </tbody>
      </table>
      <img ref={img} src={image} alt={t('viewerTitle')} />
      <p className="small">{t(radiological ? 'reportConvention' : 'reportConventionNeuro')}</p>
      {s.regions && <><h2>{t('regionsTop')}</h2>{atlasFitOk(s) ? <RegionTable stats={s} /> : <p className="small">{t('reportRegionsHidden')}</p>}</>}
      {approved?.patient_note && <><h2>{t('reportPatientNote')}</h2><p>{approved.patient_note}</p></>}
    </article>
  )
}
