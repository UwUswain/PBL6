import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'

import AccessSlipButtons from '../../components/AccessSlip'
import DateField from '../../components/DateField'
import { ErrorState, Loading, useFeedback } from '../../components/Feedback'
import FormDialog, { DeleteForm } from '../../components/FormDialog'
import PatientForm, { PatientInfo } from '../../components/PatientForm'
import VolumeDrop, { volumeProblem, type PendingVolume } from '../../components/VolumeDrop'
import { api, newRequestKey, uploadFile, type CaseDetail, type CaseSummary, type Patient } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { todayVN } from '../../lib/date'
import { useErrorText } from '../../lib/errors'
import { useI18n } from '../../lib/i18n'
import { ageOn, initials, showCode } from '../../lib/patient'
import { StatusTag, useBlockerHint, useFormat } from './common'

export default function PatientPage() {
  const { id = '' } = useParams()
  const { t } = useI18n()
  const f = useFormat()
  const navigate = useNavigate()
  const today = todayVN()  // the server's "not after today" is Vietnam's today, whatever zone this browser is in
  const fb = useFeedback()
  const errText = useErrorText()
  const { user } = useAuth()
  const [loadError, setLoadError] = useState('')
  const [patient, setPatient] = useState<Patient | null>(null)
  const age = ageOn(patient?.date_of_birth ?? null, today)
  const [cases, setCases] = useState<CaseSummary[] | null>(null)
  const [form, setForm] = useState({ study_date: today, notes: '' })  // most scans are entered the day they are taken
  const createKey = useRef('')  // kept until the case exists, so a resend cannot make a second one
  const [creating, setCreating] = useState(false)
  const [files, setFiles] = useState<PendingVolume[]>([])
  const [resuming, setResuming] = useState(false)  // the case exists, some files still to upload
  const [showDeleted, setShowDeleted] = useState(false)
  const [editRow, setEditRow] = useState<{ id: string; date: string; study_date: string; notes: string; approved: boolean } | null>(null)
  const [rowBusy, setRowBusy] = useState(false)
  const [rowError, setRowError] = useState('')
  const [toDelete, setToDelete] = useState<'patient' | CaseSummary | null>(null)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(false)
  // The password exists only here, until the dialog closes: nothing keeps it, so a lost slip means a reset.
  const [account, setAccount] = useState<{ username: string; temporary_password: string; issued_at: string } | null>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (!account) return
    dialog.current?.showModal()
    dialog.current?.querySelector<HTMLElement>('.btn-primary')?.focus()  // not the ✕ that comes first: Enter there would close it and lose the password
  }, [account])

  async function issueAccount(reset: boolean) {
    if (reset && await fb.confirm({ title: t('resetPasswordTitle'), body: t('confirmResetPatient'), ok: t('resetPassword') }) === null) return
    setError('')
    try {
      const issued = await api<{ username: string; temporary_password: string }>(`/patients/${id}/account${reset ? '/reset-password' : ''}`, { method: 'POST' })
      setAccount({ ...issued, issued_at: new Date().toISOString() })
      setPatient(await api<Patient>(`/patients/${id}`))
      fb.toast(reset ? t('toastPasswordReset', { user: issued.username }) : t('toastAccountIssued'))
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

  const caseChanged = (done: string) => {
    fb.toast(done)
    loadCases()
    api<Patient>(`/patients/${id}`).then(setPatient).catch((e) => setError(errText(e)))  // case count
  }

  async function restoreCase(c: CaseSummary) {
    setError('')
    try {
      await api(`/cases/${c.id}/restore`, { method: 'POST' })
      caseChanged(t('toastCaseRestored'))
    } catch (err) {
      setError(errText(err))
    }
  }

  async function saveCase(e: FormEvent) {
    e.preventDefault()
    if (!editRow || rowBusy) return
    setRowError('')
    setRowBusy(true)
    try {
      await api(`/cases/${editRow.id}`, { method: 'PATCH',
        body: JSON.stringify({ study_date: editRow.study_date || null, notes: editRow.notes || null }) })
      setEditRow(null)
      caseChanged(t('toastCaseSaved'))
    } catch (err) {
      setRowError(errText(err))  // the dialog stays open with what was typed
    } finally {
      setRowBusy(false)
    }
  }

  async function removeCase(c: CaseSummary, reason: string) {
    await api(`/cases/${c.id}/delete`, { method: 'POST', body: JSON.stringify({ reason }) })
    setToDelete(null)
    caseChanged(t('toastCaseDeleted'))
  }

  const blockerHint = useBlockerHint()

  async function remove(reason: string) {
    await api(`/patients/${id}/delete`, { method: 'POST', body: JSON.stringify({ reason }) })  // an error stays in the dialog
    fb.toast(t('toastPatientDeleted', { code: patient ? showCode(patient.code) : '' }))
    navigate('/doctor')
  }

  async function create(e: FormEvent) {
    e.preventDefault()
    if (creating) return
    const problem = volumeProblem(files)
    if (problem) { setError(t(problem)); return }
    createKey.current ||= newRequestKey()
    setCreating(true)
    setError('')
    try {
      // Same key on a retry: the server answers with the case made the first time, so only the missing files go up.
      const c = await api<CaseDetail>(`/patients/${id}/cases`, {
        method: 'POST',
        headers: { 'Idempotency-Key': createKey.current },
        body: JSON.stringify({ study_date: form.study_date || null, notes: form.notes || null }),
      })
      let list = files
      const set = (key: number, change: Partial<PendingVolume>) => { list = list.map((x) => (x.key === key ? { ...x, ...change } : x)); setFiles(list) }
      for (const x of files.filter((v) => !v.done)) {
        set(x.key, { progress: 0, error: '' })
        try {
          await uploadFile(`/cases/${c.id}/volumes/${x.seq}`, x.file, (p) => set(x.key, { progress: p }))
          set(x.key, { done: true })
        } catch (err) {
          set(x.key, { error: errText(err) })
        }
      }
      if (list.some((x) => !x.done)) {
        setResuming(true)
        setError(t('dropSomeFailed'))
        loadCases()
        return
      }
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
      <div className="patient-head">
        {patient && <span className="avatar" aria-hidden="true">{initials(patient.full_name) || (
          <svg viewBox="0 0 24 24" width="26" height="26" fill="currentColor"><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0z" /></svg>)}</span>}
        <div>
          <h1>{patient?.full_name ? `${patient.full_name} (${showCode(patient.code)})` : t('patientTitle', { code: patient ? showCode(patient.code) : '…' })}</h1>
          {age != null ? <p className="muted">{t('ageYears', { n: age })}</p> : patient?.birth_year != null && <p className="muted">{t('bornIn', { y: patient.birth_year })}</p>}
        </div>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      {loadError && <ErrorState message={loadError} onRetry={load} />}
      {/* React passes the slip viewer's own close event up to here: only this dialog's close forgets the password. */}
      <dialog ref={dialog} className="acc-dialog" onClose={(e) => { if (e.target === e.currentTarget) setAccount(null) }} aria-labelledby="acc-title">
        {account && (
          <>
            <button type="button" className="btn-small acc-x" aria-label={t('close')} title={t('close')} onClick={() => dialog.current?.close()}>✕</button>
            <h2 id="acc-title">{patient?.full_name ? t('tempPasswordFor', { user: patient.full_name }) : t('slipTempPassword')}</h2>
            <p className="muted small">{t('username')}: <strong>{account.username}</strong></p>
            <p className="temp-password">{account.temporary_password}</p>
            <p className="muted small">{t('patientAccountNote')}</p>
            <div className="row-actions acc-actions">
              {patient && <AccessSlipButtons data={{ patientName: patient.full_name, patientCode: patient.code, username: account.username,
                password: account.temporary_password, issuedBy: user?.display_name ?? '', issuedAt: account.issued_at }} />}
              <button type="button" className="btn-small" onClick={() => navigator.clipboard?.writeText(account.temporary_password)}>{t('copyPassword')}</button>
            </div>
          </>
        )}
      </dialog>

      <FormDialog open={!!editRow} title={editRow ? t('editCaseTitle', { date: editRow.date }) : ''} onClose={() => { setEditRow(null); setRowError('') }}>
        {(cancel) => editRow && (
          <form className="inline-form dialog-grid" onSubmit={saveCase} aria-busy={rowBusy}>
            <DateField label={t('studyDate')} value={editRow.study_date} max={today} disabled={editRow.approved}
              hint={editRow.approved ? t('dateLockedApproved') : undefined} onChange={(v) => setEditRow({ ...editRow, study_date: v })} />
            <label className="span-2">{t('notes')}<input value={editRow.notes} maxLength={2000} onChange={(e) => setEditRow({ ...editRow, notes: e.target.value })} /></label>
            {rowError && <p className="form-error span-all" role="alert">{rowError}</p>}
            <div className="row-actions dialog-actions span-all">
              <button type="button" className="btn-small" onClick={cancel} disabled={rowBusy}>{t('cancel')}</button>
              <button className="btn-primary" disabled={rowBusy}>{rowBusy ? t('saving') : t('save')}</button>
            </div>
          </form>
        )}
      </FormDialog>

      <FormDialog open={!!toDelete} onClose={() => setToDelete(null)}
        title={toDelete === 'patient' ? t('deletePatientTitle', { who: patient?.full_name || (patient ? showCode(patient.code) : '') })
          : toDelete ? t('deleteCaseTitle', { date: f.date(toDelete.study_date ?? toDelete.created_at) }) : ''}>
        {(cancel) => toDelete && (toDelete === 'patient'
          ? <DeleteForm body={t('deletePatientBody', { n: patient?.case_count ?? 0 })} okLabel={t('deletePatient')} onConfirm={remove} onCancel={cancel} />
          : <DeleteForm body={t('deleteCaseBody')} okLabel={t('deleteCase')} onConfirm={(reason) => removeCase(toDelete, reason)} onCancel={cancel} />)}
      </FormDialog>

      {patient && (
        <FormDialog open={editing} wide title={t('editPatientTitle')} onClose={() => setEditing(false)}>
          {(cancel) => (
            <PatientForm mode="edit" initial={patient} submitLabel={t('save')} onCancel={cancel}
              onSubmit={async (body) => {
                setPatient(await api<Patient>(`/patients/${id}`, { method: 'PATCH', body: JSON.stringify(body) }))
                setEditing(false)
                fb.toast(t('toastPatientSaved'))
              }} />
          )}
        </FormDialog>
      )}

      <div className="patient-cols">
      <div>
      <form className="card inline-form" onSubmit={create}>
        <h2>{t('newCase')}</h2>
        {/* Locked once the case exists: a resend returns that case, so a changed date here would be silently ignored. */}
        <DateField label={t('studyDate')} value={form.study_date} max={today} disabled={resuming} onChange={(v) => setForm({ ...form, study_date: v })} />
        <label className="span-2">{t('notes')}<input value={form.notes} maxLength={2000} disabled={resuming} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></label>
        <div className="span-all"><VolumeDrop items={files} onChange={setFiles} disabled={creating} /></div>
        <button className="btn-primary" disabled={creating}>
          {creating && files.length ? t('uploading')
            : files.some((x) => !x.done) ? t(resuming ? 'dropResume' : 'dropCreateUpload', { n: files.filter((x) => !x.done).length })
            : resuming ? t('open') : t('newCase')}
        </button>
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
              {cases.map((c) => (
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
                        <button type="button" className="btn-small" onClick={() => restoreCase(c)}>{t('restorePatient')}</button>
                      ) : (
                        <>
                          <Link className="btn-small" to={`/doctor/cases/${c.id}`}>{t('open')}</Link>
                          <button type="button" className="btn-small" onClick={() => setEditRow({ id: c.id, date: f.date(c.study_date ?? c.created_at), study_date: c.study_date?.slice(0, 10) ?? '', notes: c.notes ?? '', approved: c.status === 'approved' })}>{t('editCase')}</button>
                          <button type="button" className="btn-small" onClick={() => setToDelete(c)}>{t('deleteCase')}</button>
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
      {patient && (
        <div className="card">
          <div className="account-row">
            <h2>{t('personalInfo')}</h2>
            <div className="row-actions">
              <button type="button" className="btn-small" onClick={() => setEditing(true)}>{t('editInfo')}</button>
              <button type="button" className="btn-small" onClick={() => setToDelete('patient')}>{t('deletePatient')}</button>
            </div>
          </div>
          <PatientInfo patient={patient} />
        </div>
      )}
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
