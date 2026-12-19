import { useEffect, useState, type FormEvent } from 'react'

import { ErrorState, Loading, useFeedback } from '../components/Feedback'
import { api, ApiError } from '../lib/api'
import { useErrorText } from '../lib/errors'
import { useI18n } from '../lib/i18n'

interface Settings {
  accept_jobs: boolean
  max_upload_mb: number
  storage_quota_gb: number | null
  version: number
  updated_at: string
  updated_by: string | null
  max_upload_mb_limit: number
}

/** D2: saved with the version it was loaded at; if another admin saved first the API answers 409 and nothing changes. */
export default function AdminSettingsPage() {
  const { t, lang } = useI18n()
  const fb = useFeedback()
  const errText = useErrorText()
  const [saved, setSaved] = useState<Settings | null>(null)
  const [form, setForm] = useState({ accept_jobs: true, max_upload_mb: '', storage_quota_gb: '' })
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [busy, setBusy] = useState(false)

  const show = (s: Settings) => {
    setSaved(s)
    setForm({ accept_jobs: s.accept_jobs, max_upload_mb: String(s.max_upload_mb), storage_quota_gb: s.storage_quota_gb ? String(s.storage_quota_gb) : '' })
    setConflict(false)
    setError('')
  }
  const load = () => {
    setLoadError('')
    api<Settings>('/admin/settings').then(show).catch((e) => setLoadError(errText(e)))
  }
  useEffect(load, [])  // eslint-disable-line react-hooks/exhaustive-deps

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!saved) return
    setBusy(true)
    setError('')
    try {
      show(await api<Settings>('/admin/settings', { method: 'PUT', body: JSON.stringify({
        accept_jobs: form.accept_jobs, max_upload_mb: Number(form.max_upload_mb),
        storage_quota_gb: form.storage_quota_gb ? Number(form.storage_quota_gb) : null, version: saved.version }) }))
      fb.toast(t('toastSettingsSaved'))
    } catch (err) {
      setConflict(err instanceof ApiError && err.status === 409)
      setError(errText(err))
    } finally {
      setBusy(false)
    }
  }

  if (!saved) return <section><h1>{t('settingsTitle')}</h1>{loadError ? <ErrorState message={loadError} onRetry={load} /> : <Loading rows={4} />}</section>
  return (
    <section>
      <h1>{t('settingsTitle')}</h1>
      <form className="card settings-form" onSubmit={save}>
        <label className="switch-row">
          <input type="checkbox" role="switch" checked={form.accept_jobs} onChange={(e) => setForm({ ...form, accept_jobs: e.target.checked })} />
          <span><strong>{t('setAcceptJobs')}</strong><span className="muted small">{t('setAcceptJobsHint')}</span></span>
        </label>
        <label>{t('setMaxUpload')}
          <input type="number" required min={1} max={saved.max_upload_mb_limit} value={form.max_upload_mb}
            onChange={(e) => setForm({ ...form, max_upload_mb: e.target.value })} />
          <span className="muted small">{t('setMaxUploadHint', { max: saved.max_upload_mb_limit })}</span>
        </label>
        <label>{t('setQuota')}
          <input type="number" min={1} value={form.storage_quota_gb} onChange={(e) => setForm({ ...form, storage_quota_gb: e.target.value })} />
          <span className="muted small">{t('setQuotaHint')}</span>
        </label>
        {error && (
          <div className="form-error" role="alert">
            {error} {conflict && <button type="button" className="btn-small" onClick={load}>{t('setConflictReload')}</button>}
          </div>
        )}
        <div className="row-actions">
          <button className="btn-primary" disabled={busy}>{t('save')}</button>
          <span className="muted small">
            {saved.updated_by ? t('setLastSaved', { time: new Date(saved.updated_at).toLocaleString(lang === 'vi' ? 'vi-VN' : 'en-GB'), user: saved.updated_by }) : t('setNeverSaved')}
          </span>
        </div>
      </form>
    </section>
  )
}
