import { createContext, useContext, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'

import * as apiClient from './api'
import { ApiError, type CaseDetail, type User } from './api'
import { useI18n } from './i18n'

interface Auth {
  user: User | null
  ready: boolean // false until the first refresh attempt finishes
  login: (username: string, password: string) => Promise<User>
  logout: () => Promise<void>
  changePassword: (current: string, next: string) => Promise<User>
}

const Ctx = createContext<Auth | null>(null)

/** How long a locked page may keep unsaved work in memory (#15, agreed 16 Dec). */
const LOCK_LIMIT_MS = 15 * 60_000
/** shortcut: M6 option A (Long, 20 Dec): no page lock and no sign-in-again dialog until after the defense; a refused session
 *  goes to the sign-in page with its notice. The lock code below stays, #15 stays open: set true to bring it back. */
const PAGE_LOCK = false

/** Why the last session ended, for one line on the sign-in page. A code only: nothing about the patient. */
export type EndNotice = 'expired' | 'timeout' | 'other-account' | 'case-gone'
const NOTICE_KEY = 'pbl6-session-ended'
export function takeEndNotice(): EndNotice | null {
  const v = sessionStorage.getItem(NOTICE_KEY) as EndNotice | null
  sessionStorage.removeItem(NOTICE_KEY)
  return v
}

/** The temporary password from the sign-in that must change it, so the first change does not ask for it again.
 *  This module's memory only (never storage, URL, history or logs): a reload, another account, signing out,
 *  a refusal or 10 minutes forget it. The server still checks it. */
let firstSignIn: { id: string; password: string; at: number } | null = null
const FIRST_SIGNIN_MS = 10 * 60_000
export function recallFirstPassword(id: string): string | null {
  if (firstSignIn && (firstSignIn.id !== id || Date.now() - firstSignIn.at > FIRST_SIGNIN_MS)) firstSignIn = null
  return firstSignIn?.password ?? null
}
export const forgetFirstPassword = () => { firstSignIn = null }

// Tabs share the refresh cookie, so they tell each other when it changes hands, and lock together.
type TabMsg = { type: 'login'; id: string } | { type: 'logout' } | { type: 'lock'; id: string }
const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('pbl6-auth')
const tell = (m: TabMsg) => channel?.postMessage(m)

/** After the same account signs in again: may the page come back? A study must still be this doctor's and not approved;
 *  mask versions are never deleted on their own, so an open study also means its source version is there.
 *  Throws when the server could not be asked. */
async function pageStillAllowed(): Promise<boolean> {
  const m = location.pathname.match(/^\/doctor\/cases\/([^/]+)/)
  if (!m) return true
  try {
    return (await apiClient.api<CaseDetail>(`/cases/${m[1]}`)).status !== 'approved'
  } catch (e) {
    if (e instanceof ApiError && (e.status === 403 || e.status === 404)) return false
    throw e
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUserState] = useState<User | null>(null)
  const [ready, setReady] = useState(false)
  const [locked, setLocked] = useState(false)
  const userRef = useRef<User | null>(null)
  const settle = useRef<((ok: boolean) => void) | null>(null)
  const pending = useRef<Promise<boolean> | null>(null)  // one lock, whether a request or another tab asked for it
  const timer = useRef<number | undefined>(undefined)

  const setUser = (u: User | null) => {
    if (u?.id !== firstSignIn?.id) forgetFirstPassword()
    userRef.current = u
    setUserState(u)
  }
  const settleLock = (ok: boolean) => {
    window.clearTimeout(timer.current)
    settle.current?.(ok)
    settle.current = null
    pending.current = null
    setLocked(false)
  }
  /** Drop the page and its unsaved work: the guard unmounts it and goes to the sign-in page. */
  const drop = (notice: EndNotice | null) => {
    if (notice) sessionStorage.setItem(NOTICE_KEY, notice)
    settleLock(false)
    apiClient.clearAccessToken()
    setUser(null)
  }
  /** Hide the page and ask for the same account's password; resolves true once the page may come back. */
  const lock = (): Promise<boolean> => {
    if (pending.current) return pending.current
    setLocked(true)
    timer.current = window.setTimeout(() => drop('timeout'), LOCK_LIMIT_MS)
    return (pending.current = new Promise<boolean>((resolve) => { settle.current = resolve }))
  }
  /** Signed in again as the same account (here or in another tab): check the page, then show it or drop it. */
  const unlock = async () => {
    if (await pageStillAllowed()) settleLock(true)
    else drop('case-gone')
  }

  useEffect(() => {
    // Nothing to tell when this tab already dropped the page (signed out, timed out, study gone).
    apiClient.setSessionEndHandler((why) => { if (userRef.current) drop(why === 'other-account' ? 'other-account' : 'expired') })
    apiClient.setReauthHandler(async () => {
      const me = userRef.current
      if (!me || !PAGE_LOCK) return false
      tell({ type: 'lock', id: me.id })
      return lock()
    })
    // A reload loses the in-memory access token; the refresh cookie restores the session.
    apiClient.refreshSession().catch(() => null).then((u) => { setUser(u); setReady(true) })

    if (!channel) return
    channel.onmessage = async ({ data }: MessageEvent<TabMsg>) => {
      const mine = userRef.current
      if (data.type === 'logout') {
        drop(null)
      } else if (mine && data.id !== mine.id) {
        drop('other-account') // another account took over this browser's session
      } else if (data.type === 'lock') {
        if (mine) void lock() // the shared session was refused in another tab: this tab shows the same patient data
      } else if (!mine) {
        setUser(await apiClient.refreshSession().catch(() => null))
      } else if (settle.current) {
        const u = await apiClient.refreshSession().catch(() => null)
        if (u?.id === mine.id) await unlock().catch(() => undefined) // no answer: stays locked, the dialog can try again
      }
    }
    return () => { channel.onmessage = null }
  }, [])

  useEffect(() => {
    document.body.classList.toggle('session-locked', locked)
  }, [locked])

  const value: Auth = {
    user,
    ready,
    login: async (u, p) => {
      const me = await apiClient.login(u, p)
      firstSignIn = me.must_change_password ? { id: me.id, password: p, at: Date.now() } : null
      setUser(me); tell({ type: 'login', id: me.id }); return me },
    logout: async () => { await apiClient.logout(); setUser(null); tell({ type: 'logout' }) },
    changePassword: async (c, n) => { const me = await apiClient.changePassword(c, n); forgetFirstPassword(); setUser(me); return me },
  }
  return (
    <Ctx.Provider value={value}>
      {/* Locked: hidden (not only blurred), out of the page text and the accessibility tree, and no input; still mounted,
          so the drawing survives for the same account. */}
      <div className="session-content" style={locked ? { visibility: 'hidden' } : undefined} inert={locked}>
        {children}
      </div>
      {locked && user && (
        <ReauthDialog
          user={user}
          onSignedIn={async (me) => { setUser(me); tell({ type: 'login', id: me.id }); await unlock() }}
          onSignOut={() => { void apiClient.logout(); tell({ type: 'logout' }); drop(null) }}
        />
      )}
    </Ctx.Provider>
  )
}

/** Password only: the username is fixed, so a different person cannot pick up someone else's open page. */
function ReauthDialog({ user, onSignedIn, onSignOut }: {
  user: User
  onSignedIn: (me: User) => Promise<void>
  onSignOut: () => void
}) {
  const { t } = useI18n()
  const ref = useRef<HTMLDialogElement>(null)
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const pw = useRef<HTMLInputElement>(null)
  useEffect(() => { ref.current?.showModal(); pw.current?.focus() }, [])  // showModal alone focuses the read-only name

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const me = await apiClient.login(user.username, password)
      if (me.id !== user.id) throw new ApiError(401, 'other user')
      await onSignedIn(me)
    } catch (err) {
      setPassword('')
      setError(err instanceof ApiError && err.status === 429 ? t('errRateLimited', { min: Math.ceil((err.retryAfter ?? 60) / 60) })
        : err instanceof ApiError && err.status === 401 ? t('errLogin') : t('errNetwork'))
    } finally {
      setBusy(false)
    }
  }

  return (
    // Escape is blocked: closing without an answer would leave the waiting requests hanging.
    <dialog ref={ref} className="confirm-dialog reauth-dialog" aria-labelledby="reauth-title" onCancel={(e) => e.preventDefault()}>
      <form onSubmit={submit}>
        <h2 id="reauth-title">{t('reauthTitle')}</h2>
        <p className="muted">{t('reauthBody')}</p>
        <label>{t('username')}<input value={user.username} readOnly /></label>
        <label>{t('password')}
          <input ref={pw} type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="row-actions">
          <button type="button" className="btn-small" onClick={onSignOut}>{t('signOut')}</button>
          <button className="btn-primary" disabled={busy || !password}>{busy ? t('signingIn') : t('signIn')}</button>
        </div>
      </form>
    </dialog>
  )
}

export function useAuth(): Auth {
  const v = useContext(Ctx)
  if (!v) throw new Error('useAuth outside AuthProvider')
  return v
}
