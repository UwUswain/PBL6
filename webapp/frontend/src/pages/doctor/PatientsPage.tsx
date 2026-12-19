import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'

import { ErrorState, Loading, useFeedback } from '../../components/Feedback'
import PatientForm from '../../components/PatientForm'
import { api, type Patient } from '../../lib/api'
import { useErrorText } from '../../lib/errors'
import { useI18n, type Key } from '../../lib/i18n'
import { useFormat } from './common'

export default function PatientsPage() {
  const { t } = useI18n()
  const f = useFormat()
  const fb = useFeedback()
  const errText = useErrorText()
  const [loadError, setLoadError] = useState('')
  const [q, setQ] = useState('')
  const [deleted, setDeleted] = useState(false)
  const [adding, setAdding] = useState(false)
  const [patients, setPatients] = useState<Patient[] | null>(null)
  const [error, setError] = useState('')

  const load = (query = q, del = deleted) =>
    api<Patient[]>(`/patients?q=${encodeURIComponent(query)}&deleted=${del}`)
      .then((list) => { setPatients(list); setLoadError('') }).catch((e) => setLoadError(errText(e)))
  useEffect(() => { load('') }, [])  // eslint-disable-line react-hooks/exhaustive-deps

  async function restore(p: Patient) {
    setError('')
    try {
      await api(`/patients/${p.id}/restore`, { method: 'POST' })
      await load()
      fb.toast(t('toastPatientRestored', { code: p.code }))
    } catch (err) {
      setError(errText(err))
    }
  }

  return (
    <section>
      <h1>{t('patientsTitle')}</h1>
      <div className="toolbar">
        <label className="grow">{t('search')}
          <input type="search" value={q} placeholder={`${t('fullName')}, ${t('patientCode')}, ${t('phone')}`}
            onChange={(e) => { setQ(e.target.value); load(e.target.value) }} />
        </label>
        <button type="button" className="btn-small" onClick={() => { setDeleted(!deleted); load(q, !deleted) }}>
          {deleted ? t('showActive') : t('showDeleted')}
        </button>
        {!deleted && !adding && <button type="button" className="btn-primary" onClick={() => setAdding(true)}>{t('addPatient')}</button>}
      </div>
      {adding && (
        <PatientForm mode="create" submitLabel={t('addPatient')} onCancel={() => setAdding(false)}
          onSubmit={async (body) => {
            await api('/patients', { method: 'POST', body: JSON.stringify(body) })
            setAdding(false)
            await load()
            fb.toast(t('toastPatientAdded', { code: String(body.code) }))
          }} />
      )}
      {error && <p className="form-error" role="alert">{error}</p>}

      <div className="card table-wrap">
        {!patients ? (loadError ? <ErrorState message={loadError} onRetry={() => load()} /> : <Loading />) : patients.length === 0 ? <p className="muted pad">{t('noPatients')}</p> : (
          <table>
            <thead>
              <tr>
                <th>{t('patient')}</th><th>{t('birthYear')}</th><th>{t('sex')}</th>
                <th>{t('phone')}</th><th>{t('cases')}</th><th>{deleted ? t('status') : t('created')}</th><th />
              </tr>
            </thead>
            <tbody>
              {patients.map((p) => (
                <tr key={p.id}>
                  <td>
                    {deleted ? <strong>{p.full_name ?? p.code}</strong>
                      : <Link className="row-link" to={`/doctor/patients/${p.id}`}>{p.full_name ?? p.code}</Link>}
                    {p.full_name && <div className="muted small">{p.code}</div>}
                  </td>
                  <td>{p.birth_year ?? '–'}</td>
                  <td>{p.sex ? t(`sex${p.sex}` as Key) : '–'}</td>
                  <td className="nowrap">{p.phone ?? '–'}</td>
                  <td>{p.case_count}</td>
                  <td className={deleted ? 'muted small' : undefined}>
                    {deleted ? t('deletedOn', { date: f.date(p.deleted_at), reason: p.delete_reason ?? '' }) : f.date(p.created_at)}
                  </td>
                  <td>
                    {deleted
                      ? <button type="button" className="btn-small" onClick={() => restore(p)}>{t('restorePatient')}</button>
                      : <Link className="btn-small" to={`/doctor/patients/${p.id}`}>{t('open')}</Link>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  )
}
