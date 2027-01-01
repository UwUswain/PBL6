import { useEffect, useRef, useState, type FormEvent } from 'react'

import { ErrorState, Loading, useFeedback } from '../components/Feedback'
import FormDialog from '../components/FormDialog'
import Pager, { SearchBox } from '../components/Pager'
import { api, type Role, type User } from '../lib/api'
import { useAuth } from '../lib/auth'
import { useErrorText } from '../lib/errors'
import { useI18n, type Key } from '../lib/i18n'
import { pageQuery, usePaged, useUrlParams } from '../lib/urlParams'

const ROLE_LABEL: Record<Role, Key> = { admin: 'roleAdmin', doctor: 'roleDoctor', patient: 'rolePatient' }

interface Created { user: User; temporary_password: string }

export default function AdminUsersPage() {
  const { user: me } = useAuth()
  const { t } = useI18n()
  const fb = useFeedback()
  const errText = useErrorText()
  const [f, setF] = useUrlParams({ q: '', role: '', active: '', page: '1', size: '10' })
  const list = usePaged<User>(`/admin/users?q=${encodeURIComponent(f.q)}${f.role ? `&role=${f.role}` : ''}${f.active ? `&active=${f.active}` : ''}&${pageQuery(f.page, f.size)}`)
  const users = list.data?.items
  const [error, setError] = useState('')
  const [form, setForm] = useState({ username: '', display_name: '', role: 'doctor' as Role })
  const [temp, setTemp] = useState<Created | null>(null)
  const [adding, setAdding] = useState(false)
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)

  const load = async () => list.reload()
  useEffect(() => { if (temp) dialog.current?.showModal() }, [temp])

  async function run(action: () => Promise<unknown>, done?: string) {
    setError('')
    try { await action(); await load(); if (done) fb.toast(done) } catch (e) { setError(errText(e)) }
  }

  async function create(e: FormEvent) {
    e.preventDefault()
    if (creating) return
    setCreateError('')
    setCreating(true)
    try {
      const made = await api<Created>('/admin/users', { method: 'POST', body: JSON.stringify(form) })
      setAdding(false)
      setForm({ username: '', display_name: '', role: 'doctor' })
      setTemp(made)
      fb.toast(t('toastUserCreated', { user: made.user.username }))
      void run(load)
    } catch (err) {
      setCreateError(errText(err))  // the dialog stays open with what was typed
    } finally {
      setCreating(false)
    }
  }

  async function toggle(u: User) {
    if (u.is_active && await fb.confirm({ title: t('disableUserTitle', { user: u.username }), body: t('disableUserBody'), ok: t('disable'), danger: true }) === null) return
    run(() => api(`/admin/users/${u.id}`, { method: 'PATCH', body: JSON.stringify({ is_active: !u.is_active }) }),
      t(u.is_active ? 'toastUserDisabled' : 'toastUserEnabled', { user: u.username }))
  }
  async function reset(u: User) {
    if (await fb.confirm({ title: t('resetPasswordTitle'), body: t('confirmReset', { user: u.username }), ok: t('resetPassword') }) === null) return
    run(async () => setTemp(await api<Created>(`/admin/users/${u.id}/reset-password`, { method: 'POST' })),
      t('toastPasswordReset', { user: u.username }))
  }

  return (
    <section>
      <h1>{t('usersTitle')}</h1>

      <FormDialog open={adding} title={t('createUser')} onClose={() => { setAdding(false); setCreateError(''); setForm({ username: '', display_name: '', role: 'doctor' }) }}>
        {(cancel) => (
      <form className="dialog-form" onSubmit={create} aria-busy={creating}>
        <label>{t('username')}
          <input value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} pattern="[A-Za-z0-9._\-]{3,64}" required />
        </label>
        <label>{t('displayName')}
          <input value={form.display_name} onChange={(e) => setForm({ ...form, display_name: e.target.value })} required />
        </label>
        <label>{t('role')}
          <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>
            {(['doctor', 'admin'] as Role[]).map((r) => <option key={r} value={r}>{t(ROLE_LABEL[r])}</option>)}
          </select>
        </label>
        {createError && <p className="form-error" role="alert">{createError}</p>}
        <div className="row-actions dialog-actions">
          <button type="button" className="btn-small" onClick={cancel} disabled={creating}>{t('cancel')}</button>
          <button className="btn-primary" disabled={creating || !form.username || !form.display_name}>{creating ? t('saving') : t('createUser')}</button>
        </div>
      </form>
        )}
      </FormDialog>

      {error && <p className="form-error" role="alert">{error}</p>}

      <div className="toolbar">
        <SearchBox value={f.q} label={t('search')} placeholder={t('searchUsers')} onSearch={(q) => setF({ q, page: '1' })} />
        <button type="button" className="btn-primary" onClick={() => setAdding(true)}>{t('createUser')}</button>
        <label>{t('role')}
          <select value={f.role} onChange={(e) => setF({ role: e.target.value, page: '1' }, true)}>
            <option value="">{t('allRoles')}</option>
            {(['doctor', 'admin', 'patient'] as Role[]).map((r) => <option key={r} value={r}>{t(ROLE_LABEL[r])}</option>)}
          </select>
        </label>
        <label>{t('status')}
          <select value={f.active} onChange={(e) => setF({ active: e.target.value, page: '1' }, true)}>
            <option value="">{t('allStatuses')}</option>
            <option value="true">{t('active')}</option>
            <option value="false">{t('disabled')}</option>
          </select>
        </label>
      </div>

      <div className="card table-wrap">
        {!users ? (list.error ? <ErrorState message={list.error} onRetry={list.reload} /> : <Loading />) : users.length === 0 ? <p className="muted pad">{t('noMatch')}</p> : (
          <table>
            <thead>
              <tr><th>{t('username')}</th><th>{t('displayName')}</th><th>{t('role')}</th><th>{t('status')}</th><th>{t('actions')}</th></tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td>{u.username}{u.id === me?.id && <span className="muted"> ({t('you')})</span>}</td>
                  <td>{u.display_name}</td>
                  <td><span className={`tag role-${u.role}`}>{t(ROLE_LABEL[u.role])}</span></td>
                  <td>
                    <span className={`tag ${u.is_active ? 'ok' : 'off'}`}>{t(u.is_active ? 'active' : 'disabled')}</span>
                    {u.must_change_password && <span className="tag warn">{t('mustChange')}</span>}
                  </td>
                  <td className="row-actions">
                    {u.id !== me?.id && <button type="button" className="btn-small" onClick={() => toggle(u)}>{t(u.is_active ? 'disable' : 'enable')}</button>}
                    <button type="button" className="btn-small" onClick={() => reset(u)}>{t('resetPassword')}</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {list.data && <Pager page={Number(f.page) || 1} total={list.data.total} size={f.size} onPage={(n) => setF({ page: String(n) }, true)} onSize={(size) => setF({ size, page: '1' }, true)} />}

      <dialog ref={dialog} onClose={() => setTemp(null)} aria-labelledby="temp-title">
        {temp && (
          <>
            <h2 id="temp-title">{t('tempPasswordFor', { user: temp.user.username })}</h2>
            <p className="temp-password">{temp.temporary_password}</p>
            <p className="muted small">{t('tempPasswordNote')}</p>
            <div className="row-actions">
              <button type="button" className="btn-small" onClick={() => navigator.clipboard?.writeText(temp.temporary_password)}>{t('copy')}</button>
              <button type="button" className="btn-primary" onClick={() => dialog.current?.close()}>{t('close')}</button>
            </div>
          </>
        )}
      </dialog>
    </section>
  )
}
