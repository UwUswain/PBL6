import { useState, type FormEvent } from 'react'

const NOTICE = { expired: 'endedExpired', timeout: 'endedTimeout', 'other-account': 'endedOtherAccount', 'case-gone': 'endedCaseGone' } as const satisfies Record<EndNotice, string>
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'

import { Brand, LangSwitch, ThemeSwitch } from '../components/AppShell'
import SliceScroller from '../components/SliceScroller'
import { ApiError } from '../lib/api'
import { takeEndNotice, useAuth, type EndNotice } from '../lib/auth'
import { useI18n } from '../lib/i18n'
import { homeFor } from '../routes'

export default function LoginPage() {
  const { user, login, logout } = useAuth()
  const { t } = useI18n()
  const navigate = useNavigate()
  // ?u= from the access slip's QR: a username only, filled in and still editable; anything else is ignored.
  const fromSlip = (useSearchParams()[0].get('u') ?? '').trim().toLowerCase()
  const slipUser = /^[a-z0-9._-]{3,64}$/.test(fromSlip) ? fromSlip : ''
  const [username, setUsername] = useState(slipUser)
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice] = useState(takeEndNotice)  // read once: a reload of the sign-in page does not repeat it

  if (user && (!slipUser || slipUser === user.username)) return <Navigate to={homeFor(user)} replace />

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      await login(username, password)
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) {
        setError(t('errRateLimited', { min: Math.ceil((err.retryAfter ?? 60) / 60) }))
      } else if (err instanceof ApiError && err.status === 401) {
        setError(t('errLogin'))
      } else {
        setError(t('errNetwork'))
      }
      setPassword('')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="auth-screen">
      <header className="topbar"><Brand /><div className="topbar-right"><Link className="btn-ghost" to="/">{t('landAbout')}</Link><ThemeSwitch /><LangSwitch /></div></header>
      <div className="login-split">
      <section className="login-art">
        <h2>{t('loginHeadline')}</h2>
        <p>{t('loginAbout')}</p>
        <SliceScroller />
      </section>
      <main className="auth-card">
        <h1>{t('loginTitle')}</h1>
        <p className="muted">{t('loginHint')}</p>
        {notice && <p className="notice" role="status">{t(NOTICE[notice])}</p>}
        {user ? (
          // A slip for someone else while signed in: say so and let them choose; never sign out on its own.
          <div className="slip-switch">
            <p className="notice" role="status">{t('slipOtherAccount', { a: user.username, b: slipUser })}</p>
            <button type="button" className="btn-primary" onClick={() => void logout()}>{t('slipSwitch', { b: slipUser })}</button>
            <button type="button" className="btn-ghost" onClick={() => navigate(homeFor(user), { replace: true })}>{t('slipStay', { a: user.username })}</button>
          </div>
        ) : <form onSubmit={submit} noValidate>
          <label>{t('username')}
            <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" required autoFocus={!slipUser} />
          </label>
          <label>{t('password')}
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required autoFocus={!!slipUser} />
          </label>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="btn-primary" disabled={busy || !username || !password}>{busy ? t('signingIn') : t('signIn')}</button>
        </form>}
      </main>
      </div>
    </div>
  )
}
