import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'

import { ErrorState, Loading, useFeedback } from '../../components/Feedback'
import PatientForm, { PatientInfo } from '../../components/PatientForm'
import { api, newRequestKey, type CaseDetail, type CaseSummary, type Patient } from '../../lib/api'
import { useErrorText } from '../../lib/errors'
import { useI18n } from '../../lib/i18n'
import { StatusTag, useFormat } from './common'

export default function PatientPage() {
  const { id = '' } = useParams()
  const { t } = useI18n()
  const f = useFormat()
  const navigate = useNavigate()
  const today = new Date().toLocaleDateString('en-CA')  // yyyy-mm-dd in local time, for <input max>
  const fb = useFeedback()
  const errText = useErrorText()
  const [loadError, setLoadError] = useState('')
  const [patient, setPatient] = useState<Patient | null>(null)
  const [cases, setCases] = useState<CaseSummary[] | null>(null)
  const [form, setForm] = useState({ study_date: '', notes: '' })
  const createKey = useRef('')  // kept until the case exists, so a resend cannot make a second one
  const [creating, setCreating] = useState(false)
  const [showDeleted, setShowDeleted] = useState(false)
  const [editRow, setEditRow] = useState<{ id: string; study_date: string; notes: string } | null>(null)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(false)
  const [account, setAccount] = useState<{ username: string; temporary_password: string } | null>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { if (account) dialog.current?.showModal() }, [account])

  async function issueAccount(reset: boolean) {
    if (reset && await fb.confirm({ title: t('resetPasswordTitle'), body: t('confirmResetPatient'), ok: t('resetPassword') }) === null) return
    setError('')
    try {
      setAccount(await api(`/patients/${id}/account${reset ? '/reset-password' : ''}`, { method: 'POST' }))
      setPatient(await api<Patient>(`/patients/${id}`))
      fb.toast(reset ? t('toastPasswordReset', { user: `bn-${patient?.code.toLowerCase()}` }) : t('toastAccountIssued'))
    } catch (err) {
      setError(errText(err))
    }
  }

  const loadCases = (deleted = showDeleted) => {
    setCases(null)
    api<CaseSummary[]>(`/patients/${id}/cases?deleted=${deleted}`).then(setCases).catch((e) => setLoadError(errText(e)))
  }
  const load = () => {
    setLoadError('')
    api<Patient>(`/patients/${id}`).then(setPatient).catch((e) => setLoadError(errText(e)))
    loadCases()
  }
  useEffect(load, [id])  // eslint-disable-line react-hooks/exhaustive-deps

  async function caseAction(run: () => Promise<unknown>, done: string) {
    setError('')
    try {
      await run()
      fb.toast(done)
      setEditRow(null)
      loadCases()
      setPatient(await api<Patient>(`/patients/${id}`))  // case count
    } catch (err) {
      setError(errText(err))
    }
  }

  const saveCase = (e: FormEvent) => {
    e.preventDefault()
    if (!editRow) return
    caseAction(() => api(`/cases/${editRow.id}`, { method: 'PATCH',
      body: JSON.stringify({ study_date: editRow.study_date || null, notes: editRow.notes || null }) }), t('toastCaseSaved'))
  }

  async function removeCase(c: CaseSummary) {
    const reason = await fb.confirm({ title: t('deleteCaseTitle', { date: f.date(c.study_date ?? c.created_at) }), body: t('deleteCaseBody'),
      ok: t('deleteCase'), danger: true, input: { label: t('deleteReason'), minLength: 3 } })
    if (reason) caseAction(() => api(`/cases/${c.id}/delete`, { method: 'POST', body: JSON.stringify({ reason }) }), t('toastCaseDeleted'))
  }

  const blockerHint = (c: CaseSummary) => {
    const missing = c.run_blockers.filter((b) => b.startsWith('missing:')).map((b) => b.slice(8))
    if (missing.length) return t('blockMissing', { list: missing.join(', ') })
    return c.run_blockers.includes('no_model') && c.status === 'ready' ? t('blockNoModel') : ''
  }

  async function remove() {
    const reason = await fb.confirm({ title: t('deletePatientTitle'), body: t('deleteReasonPrompt'), ok: t('deletePatient'), danger: true,
      input: { label: t('deleteReason'), minLength: 3 } })
    if (!reason) return
    setError('')
    try {
      await api(`/patients/${id}/delete`, { method: 'POST', body: JSON.stringify({ reason }) })
      fb.toast(t('toastPatientDeleted', { code: patient?.code ?? '' }))
      navigate('/doctor')
    } catch (err) {
      setError(errText(err))
    }
  }

  async function create(e: FormEvent) {
    e.preventDefault()
    if (creating) return
    createKey.current ||= newRequestKey()
    setCreating(true)
    setError('')
    try {
      const c = await api<CaseDetail>(`/patients/${id}/cases`, {
        method: 'POST',
        headers: { 'Idempotency-Key': createKey.current },
        body: JSON.stringify({ study_date: form.study_date || null, notes: form.notes || null }),
      })
      createKey.current = ''
      navigate(`/doctor/cases/${c.id}`)
    } catch (err) {
      setError(errText(err))
    } finally {
      setCreating(false)
    }
  }

  return (
    <section>
      <p><Link to="/doctor">← {t('navPatients')}</Link></p>
      <h1>{patient?.full_name ? `${patient.full_name} (${patient.code})` : t('patientTitle', { code: patient?.code ?? '…' })}</h1>
      {error && <p className="form-error" role="alert">{error}</p>}
      {loadError && <ErrorState message={loadError} onRetry={load} />}
      <dialog ref={dialog} onClose={() => setAccount(null)} aria-labelledby="acc-title">
        {account && (
          <>
            <h2 id="acc-title">{t('tempPasswordFor', { user: account.username })}</h2>
            <p className="muted small">{t('username')}: <strong>{account.username}</strong></p>
            <p className="temp-password">{account.temporary_password}</p>
            <p className="muted small">{t('patientAccountNote')}</p>
            <div className="row-actions">
              <button type="button" className="btn-small" onClick={() => navigator.clipboard?.writeText(`${account.username} / ${account.temporary_password}`)}>{t('copy')}</button>
              <button type="button" className="btn-primary" onClick={() => dialog.current?.close()}>{t('close')}</button>
            </div>
          </>
        )}
      </dialog>

      <div className="patient-cols">
      <div>
      <form className="card inline-form" onSubmit={create}>
        <h2>{t('newCase')}</h2>
        <label>{t('studyDate')}<input type="date" max={today} value={form.study_date} onChange={(e) => setForm({ ...form, study_date: e.target.value })} /></label>
        <label className="span-2">{t('notes')}<input value={form.notes} maxLength={2000} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></label>
        <button className="btn-primary" disabled={creating}>{t('newCase')}</button>
      </form>
      <div className="list-toolbar">
        <button type="button" className="btn-small" onClick={() => { setShowDeleted(!showDeleted); setEditRow(null); loadCases(!showDeleted) }}>
          {showDeleted ? t('showActiveCases') : t('showDeletedCases')}
        </button>
      </div>
      <div className="card table-wrap">
        {!cases ? <Loading /> : cases.length === 0 ? <p className="muted pad">{showDeleted ? t('noDeletedCases') : t('noCases')}</p> : (
          <table>
            <thead><tr><th>{t('studyDate')}</th><th>{t('status')}</th><th>{t('notes')}</th><th>{showDeleted ? '' : t('updated')}</th><th /></tr></thead>
            <tbody>
              {cases.map((c) => editRow?.id === c.id ? (
                <tr key={c.id}>
                  <td colSpan={5}>
                    <form className="inline-form case-edit" onSubmit={saveCase}>
                      <label>{t('studyDate')}<input type="date" max={today} value={editRow.study_date} onChange={(e) => setEditRow({ ...editRow, study_date: e.target.value })} /></label>
                      <label className="span-2">{t('notes')}<input value={editRow.notes} maxLength={2000} onChange={(e) => setEditRow({ ...editRow, notes: e.target.value })} /></label>
                      <div className="row-actions">
                        <button type="button" className="btn-small" onClick={() => setEditRow(null)}>{t('cancel')}</button>
                        <button className="btn-primary">{t('save')}</button>
                      </div>
                    </form>
                  </td>
                </tr>
              ) : (
                <tr key={c.id}>
                  <td>{f.date(c.study_date)}</td>
                  <td>
                    <StatusTag status={c.status} />
                    {!showDeleted && blockerHint(c) && <div className="muted small">{blockerHint(c)}</div>}
                  </td>
                  <td className="muted">{c.notes}</td>
                  <td className={showDeleted ? 'muted small' : undefined}>
                    {showDeleted ? t('deletedOn', { date: f.date(c.deleted_at ?? null), reason: c.delete_reason ?? '' }) : f.time(c.updated_at)}
                  </td>
                  <td>
                    <div className="row-actions nowrap">
                      {showDeleted ? (
                        <button type="button" className="btn-small" onClick={() => caseAction(() => api(`/cases/${c.id}/restore`, { method: 'POST' }), t('toastCaseRestored'))}>{t('restorePatient')}</button>
                      ) : (
                        <>
                          <Link className="btn-small" to={`/doctor/cases/${c.id}`}>{t('open')}</Link>
                          <button type="button" className="btn-small" onClick={() => setEditRow({ id: c.id, study_date: c.study_date?.slice(0, 10) ?? '', notes: c.notes ?? '' })}>{t('editCase')}</button>
                          <button type="button" className="btn-small" onClick={() => removeCase(c)}>{t('deleteCase')}</button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      </div>
      <div>
      {patient && (editing ? (
        <PatientForm mode="edit" initial={patient} submitLabel={t('save')} onCancel={() => setEditing(false)}
          onSubmit={async (body) => {
            setPatient(await api<Patient>(`/patients/${id}`, { method: 'PATCH', body: JSON.stringify(body) }))
            setEditing(false)
            fb.toast(t('toastPatientSaved'))
          }} />
      ) : (
        <div className="card">
          <div className="account-row">
            <h2>{t('personalInfo')}</h2>
            <div className="row-actions">
              <button type="button" className="btn-small" onClick={() => setEditing(true)}>{t('editInfo')}</button>
              <button type="button" className="btn-small" onClick={remove}>{t('deletePatient')}</button>
            </div>
          </div>
          <PatientInfo patient={patient} />
        </div>
      ))}
      {patient && (
        <div className="card account-row">
          <div>
            <h2>{t('patientAccount')}</h2>
            <p className="muted small">{patient.has_account ? t('accountExists', { user: `bn-${patient.code.toLowerCase()}` }) : t('accountHint')}</p>
          </div>
          <button type="button" className={patient.has_account ? 'btn-small' : 'btn-primary'} onClick={() => issueAccount(patient.has_account)}>
            {patient.has_account ? t('resetPassword') : t('giveAccount')}
          </button>
        </div>
      )}
      </div>
      </div>
    </section>
  )
}
