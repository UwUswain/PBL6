import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'

import { ErrorState, Loading, useFeedback } from '../../components/Feedback'
import FormDialog from '../../components/FormDialog'
import Pager, { SearchBox } from '../../components/Pager'
import PatientForm from '../../components/PatientForm'
import { api, type Patient } from '../../lib/api'
import { useErrorText } from '../../lib/errors'
import { useI18n, type Key } from '../../lib/i18n'
import { mistypedCode, showCode } from '../../lib/patient'
import { lastPage, pageQuery, usePaged, useUrlParams } from '../../lib/urlParams'
import { useFormat } from './common'

export default function PatientsPage() {
  const { t } = useI18n()
  const f = useFormat()
  const fb = useFeedback()
  const errText = useErrorText()
  const [p, setP] = useUrlParams({ q: '', deleted: '', page: '1', size: '10' })
  const deleted = p.deleted === '1'
  const page = Number(p.page) || 1
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState('')
  const list = usePaged<Patient>(`/patients?q=${encodeURIComponent(p.q)}&deleted=${deleted}&${pageQuery(p.page, p.size)}`)
  const patients = list.data?.items
  useEffect(() => {  // the last page emptied (restored or deleted elsewhere): step back
    if (list.data && list.data.items.length === 0 && page > 1) setP({ page: lastPage(list.data.total, p.size) })
  }, [list.data])  // eslint-disable-line react-hooks/exhaustive-deps

  async function restore(pt: Patient) {
    setError('')
    try {
      await api(`/patients/${pt.id}/restore`, { method: 'POST' })
      list.reload()
      fb.toast(t('toastPatientRestored', { code: showCode(pt.code) }))
    } catch (err) {
      setError(errText(err))
    }
  }

  return (
    <section>
      <h1>{t('patientsTitle')}</h1>
      <div className="toolbar">
        <SearchBox value={p.q} label={t('search')} placeholder={`${t('fullName')}, ${t('patientCode')}, ${t('phone')}`}
          onSearch={(q) => setP({ q, page: '1' })} />
        <button type="button" className="btn-small" onClick={() => setP({ deleted: deleted ? '' : '1', page: '1' }, true)}>
          {deleted ? t('showActive') : t('showDeleted')}
        </button>
        {!deleted && <button type="button" className="btn-primary" onClick={() => setAdding(true)}>{t('addPatient')}</button>}
      </div>
      <FormDialog open={adding} wide title={t('addPatient')} onClose={() => setAdding(false)}>
        {(cancel) => (
          <PatientForm mode="create" submitLabel={t('addPatient')} onCancel={cancel}
            onSubmit={async (body) => {
              const made = await api<Patient>('/patients', { method: 'POST', body: JSON.stringify(body) })
              setAdding(false)
              setP({ q: '', page: '1' })  // newest first: the new record is at the top of page 1
              list.reload()
              fb.toast(t('toastPatientAdded', { code: showCode(made.code) }))
            }} />
        )}
      </FormDialog>
      {error && <p className="form-error" role="alert">{error}</p>}

      <div className="card table-wrap">
        {!patients ? (list.error ? <ErrorState message={list.error} onRetry={list.reload} /> : <Loading />)
          : patients.length === 0 ? <p className="muted pad">{p.q ? t(mistypedCode(p.q) ? 'codeMistyped' : 'noMatch') : t('noPatients')}</p> : (
          <table>
            <thead>
              <tr>
                <th>{t('patient')}</th><th>{t('birthYear')}</th><th>{t('sex')}</th>
                <th>{t('phone')}</th><th>{t('cases')}</th><th>{deleted ? t('status') : t('created')}</th><th />
              </tr>
            </thead>
            <tbody>
              {patients.map((pt) => (
                <tr key={pt.id}>
                  <td>
                    {deleted ? <strong>{pt.full_name ?? showCode(pt.code)}</strong>
                      : <Link className="row-link" to={`/doctor/patients/${pt.id}`}>{pt.full_name ?? showCode(pt.code)}</Link>}
                    {pt.full_name && <div className="muted small">{showCode(pt.code)}</div>}
                  </td>
                  <td>{pt.birth_year ?? '–'}</td>
                  <td>{pt.sex ? t(`sex${pt.sex}` as Key) : '–'}</td>
                  <td className="nowrap">{pt.phone ?? '–'}</td>
                  <td>{pt.case_count}</td>
                  <td className={deleted ? 'muted small' : undefined}>
                    {deleted ? t('deletedOn', { date: f.date(pt.deleted_at), reason: pt.delete_reason ?? '' }) : f.date(pt.created_at)}
                  </td>
                  <td>
                    {deleted
                      ? <button type="button" className="btn-small" onClick={() => restore(pt)}>{t('restorePatient')}</button>
                      : <Link className="btn-small" to={`/doctor/patients/${pt.id}`}>{t('open')}</Link>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {list.error && patients && <ErrorState message={list.error} onRetry={list.reload} />}
      {list.data && <Pager page={page} total={list.data.total} size={p.size} onPage={(n) => setP({ page: String(n) }, true)} onSize={(size) => setP({ size, page: '1' }, true)} />}
    </section>
  )
}
