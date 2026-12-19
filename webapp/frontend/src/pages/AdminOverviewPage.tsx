import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'

import { ErrorState, Loading } from '../components/Feedback'
import { api } from '../lib/api'
import { useErrorText } from '../lib/errors'
import { useI18n } from '../lib/i18n'

interface Overview {
  users: Record<string, { active: number; disabled: number }>
  patients: number
  patient_accounts: number
  cases: Record<string, number>
  approved_visible: number
  jobs_now: Record<string, number>
  jobs_24h: Record<string, number>
  worker_last_seen: string | null
  models_available: number
  uploads_bytes: number
  disk: { total_bytes: number; free_bytes: number } | null
  settings: { accept_jobs: boolean; storage_quota_gb: number | null }
}

const GB = 2 ** 30
const size = (b: number) => (b >= GB ? `${(b / GB).toFixed(1)} GB` : `${Math.round(b / 2 ** 20)} MB`)

/** D1: counts only. The admin runs the system but does not see who the patients are. */
export default function AdminOverviewPage() {
  const { t, lang } = useI18n()
  const errText = useErrorText()
  const [o, setO] = useState<Overview | null>(null)
  const [error, setError] = useState('')
  const load = () => {
    setError('')
    api<Overview>('/admin/overview').then(setO).catch((e) => setError(errText(e)))
  }
  useEffect(load, [])  // eslint-disable-line react-hooks/exhaustive-deps

  if (!o) return <section><h1>{t('overviewTitle')}</h1>{error ? <ErrorState message={error} onRetry={load} /> : <Loading rows={6} />}</section>
  const u = (role: string) => o.users[role] ?? { active: 0, disabled: 0 }
  const totalCases = Object.values(o.cases).reduce((a, b) => a + b, 0)
  const stat = (label: string, value: string | number, sub?: string) => (
    <div><dt>{label}</dt><dd>{value}</dd>{sub && <span className="muted small">{sub}</span>}</div>
  )
  const quota = o.settings.storage_quota_gb

  return (
    <section>
      <div className="page-head">
        <h1>{t('overviewTitle')}</h1>
        <button type="button" className="btn-small" onClick={load}>{t('refresh')}</button>
      </div>
      {!o.settings.accept_jobs && <p className="notice warn" role="status">{t('ovJobsPaused')} · <Link to="/admin/settings">{t('navSettings')}</Link></p>}

      <h2>{t('ovAccounts')}</h2>
      <dl className="stats">
        {stat(t('ovDoctors'), u('doctor').active, t('ovActiveDisabled', { a: u('doctor').active, d: u('doctor').disabled }))}
        {stat(t('ovAdmins'), u('admin').active, t('ovActiveDisabled', { a: u('admin').active, d: u('admin').disabled }))}
        {stat(t('ovPatientAccounts'), u('patient').active, t('ovActiveDisabled', { a: u('patient').active, d: u('patient').disabled }))}
        {stat(t('ovPatients'), o.patients)}
      </dl>

      <h2>{t('ovClinical')}</h2>
      <dl className="stats">
        {stat(t('ovCases'), totalCases)}
        {stat(t('ovAwaiting'), o.cases.awaiting_review ?? 0)}
        {stat(t('st_failed'), o.cases.failed ?? 0)}
        {stat(t('ovApproved'), o.approved_visible)}
      </dl>

      <h2>{t('ovAi')}</h2>
      <dl className="stats">
        {stat(t('ovQueue'), `${o.jobs_now.queued ?? 0} / ${o.jobs_now.running ?? 0}`,
          t('ovDay', { ok: o.jobs_24h.succeeded ?? 0, fail: o.jobs_24h.failed ?? 0 }))}
        {stat(t('ovModels'), o.models_available)}
        <div className="span-2">
          <dt>{t('ovWorkerSeen')}</dt>
          <dd className="dd-text">{o.worker_last_seen ? new Date(o.worker_last_seen).toLocaleString(lang === 'vi' ? 'vi-VN' : 'en-GB') : t('ovWorkerNever')}</dd>
          <span className="muted small">{t('ovWorkerNote')}</span>
        </div>
      </dl>

      <h2>{t('ovStorage')}</h2>
      <dl className="stats">
        {stat(t('ovUploads'), size(o.uploads_bytes), quota ? t('ovQuota', { q: quota }) : undefined)}
        {o.disk && stat(t('ovDiskFree'), size(o.disk.free_bytes), `/ ${size(o.disk.total_bytes)}`)}
      </dl>
    </section>
  )
}
