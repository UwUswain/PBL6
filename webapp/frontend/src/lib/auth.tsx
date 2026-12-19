import { createContext, useContext, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'

import * as apiClient from './api'
import { ApiError, type User } from './api'
import { useI18n } from './i18n'

interface Auth {
  user: User | null
  ready: boolean // false until the first refresh attempt finishes
  login: (username: string, password: string) => Promise<User>
  logout: () => Promise<void>
  changePassword: (current: string, next: string) => Promise<User>
}

const Ctx = createContext<Auth | null>(null)

// Tabs share the refresh cookie, so they tell each other when it changes hands.
type TabMsg = { type: 'login'; id: string } | { type: 'logout' }
const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('pbl6-auth')
const tell = (m: TabMsg) => channel?.postMessage(m)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUserState] = useState<User | null>(null)
  const [ready, setReady] = useState(false)
  const [asking, setAsking] = useState(false)
  const userRef = useRef<User | null>(null)
  const settle = useRef<((ok: boolean) => void) | null>(null)

  const setUser = (u: User | null) => {
    userRef.current = u
    apiClient.setSessionUser(u?.id ?? null)
    setUserState(u)
  }
  const answer = (ok: boolean) => {
    settle.current?.(ok)
    settle.current = null
    setAsking(false)
  }

  useEffect(() => {
    apiClient.setSessionEndHandler(() => setUser(null))
    // The page stays mounted while the dialog is open, so unsaved input (notes, mask strokes) survives.
    apiClient.setReauthHandler(() => userRef.current
      ? new Promise<boolean>((resolve) => { settle.current = resolve; setAsking(true) })
      : Promise.resolve(false))
    // A reload loses the in-memory access token; the refresh cookie restores the session.
    apiClient.refreshSession().catch(() => null).then((u) => { setUser(u); setReady(true) })

    if (!channel) return
    channel.onmessage = async ({ data }: MessageEvent<TabMsg>) => {
      const mine = userRef.current
      if (data.type === 'logout') {
        apiClient.clearAccessToken()
        answer(false)
        setUser(null)
      } else if (mine && data.id !== mine.id) {
        location.reload() // another account took over this browser's session
      } else if (!mine || settle.current) {
        const u = await apiClient.refreshSession().catch(() => null)
        if (!mine) setUser(u)
        else answer(u?.id === mine.id)
      }
    }
    return () => { channel.onmessage = null }
  }, [])

  const value: Auth = {
    user,
    ready,
    login: async (u, p) => { const me = await apiClient.login(u, p); setUser(me); tell({ type: 'login', id: me.id }); return me },
    logout: async () => { await apiClient.logout(); setUser(null); tell({ type: 'logout' }) },
    changePassword: async (c, n) => { const me = await apiClient.changePassword(c, n); setUser(me); return me },
  }
  return (
    <Ctx.Provider value={value}>
      {children}
      {asking && user && (
        <ReauthDialog
          user={user}
          onDone={(me) => { if (me) { setUser(me); tell({ type: 'login', id: me.id }) } answer(!!me) }}
        />
      )}
    </Ctx.Provider>
  )
}

/** Password only: the username is fixed, so a different person cannot pick up someone else's open page. */
function ReauthDialog({ user, onDone }: { user: User; onDone: (me: User | null) => void }) {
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
      onDone(me)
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
    <dialog ref={ref} className="confirm-dialog" aria-labelledby="reauth-title" onCancel={(e) => e.preventDefault()}>
      <form onSubmit={submit}>
        <h2 id="reauth-title">{t('reauthTitle')}</h2>
        <p className="muted">{t('reauthBody')}</p>
        <label>{t('username')}<input value={user.username} readOnly /></label>
        <label>{t('password')}
          <input ref={pw} type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="row-actions">
          <button type="button" className="btn-small" onClick={() => onDone(null)}>{t('signOut')}</button>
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
