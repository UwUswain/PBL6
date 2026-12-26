import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'

import { Brand, LangSwitch, ThemeSwitch } from '../components/AppShell'
import { useFeedback } from '../components/Feedback'
import { ApiError } from '../lib/api'
import { forgetFirstPassword, recallFirstPassword, useAuth } from '../lib/auth'
import { useErrorText } from '../lib/errors'
import { useI18n } from '../lib/i18n'
import { homeFor } from '../routes'

export default function ChangePasswordPage() {
  const { user, changePassword, logout } = useAuth()
  const { t } = useI18n()
  const navigate = useNavigate()
  const fb = useFeedback()
  const errText = useErrorText()
  // Forced change straight after signing in with the temporary password: it is still in memory, so not asked again.
  const [remembered, setRemembered] = useState(() => (user?.must_change_password ? recallFirstPassword(user.id) : null))
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (next !== confirm) { setError(t('errMismatch')); return }
    setBusy(true)
    setError('')
    try {
      const me = await changePassword(remembered ?? current, next)
      fb.toast(t('toastPasswordChanged'))
      navigate(homeFor(me), { replace: true })
    } catch (err) {
      if (remembered && err instanceof ApiError && err.message === 'Current password is wrong') {
        forgetFirstPassword()
        setRemembered(null)  // ask for it after all
      }
      setError(errText(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="auth-screen">
      <header className="topbar"><Brand /><div className="topbar-right"><ThemeSwitch /><LangSwitch /></div></header>
      <main className="auth-card">
        <h1>{t('changeTitle')}</h1>
        {user?.must_change_password && <p className="notice">{t('changeForced')}</p>}
        <form onSubmit={submit} noValidate>
          {remembered ? <p className="muted small">{t('changeRemembered')}</p> : <label>{t('currentPassword')}
            <input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" required autoFocus />
          </label>}
          <label>{t('newPassword')}
            <input type="password" autoFocus={!!remembered} value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" minLength={12} required aria-describedby="pw-rule" />
          </label>
          <p id="pw-rule" className="muted small">{t('passwordRule')}</p>
          <label>{t('confirmPassword')}
            <input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" required />
          </label>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="btn-primary" disabled={busy || !(remembered || current) || !next || !confirm}>{busy ? t('saving') : t('save')}</button>
          {/* Opened by choice (not forced): a way back to where the user came from, or home on a fresh tab. */}
          {user && !user.must_change_password && <button type="button" className="btn-ghost"
            onClick={() => ((history.state?.idx ?? 0) > 0 ? navigate(-1) : navigate(homeFor(user)))}>{t('goBack')}</button>}
          <button type="button" className="btn-ghost" onClick={logout}>{t('signOut')}</button>
        </form>
      </main>
    </div>
  )
}
