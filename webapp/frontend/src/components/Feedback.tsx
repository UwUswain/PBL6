// Shared feedback: short notices after an action, a confirm dialog that says what will happen,
// loading placeholders, an error box with retry, and a boundary so one broken page does not blank the app.
import { Component, createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react'

import { useI18n } from '../lib/i18n'

type Tone = 'ok' | 'error'
interface Toast { id: number; text: string; tone: Tone }
interface ConfirmOptions {
  title: string
  body?: string
  ok: string
  danger?: boolean
  input?: { label: string; minLength?: number }  // ask for a value, e.g. a delete reason
}
interface Feedback {
  toast: (text: string, tone?: Tone) => void
  /** Resolves to null when cancelled, otherwise the typed value ('' when there is no input). */
  confirm: (o: ConfirmOptions) => Promise<string | null>
}

const Ctx = createContext<Feedback | null>(null)
let nextId = 1

export function FeedbackProvider({ children }: { children: ReactNode }) {
  const { t } = useI18n()
  const [toasts, setToasts] = useState<Toast[]>([])
  const [ask, setAsk] = useState<ConfirmOptions | null>(null)
  const [value, setValue] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  const settle = useRef<(v: string | null) => void>(() => {})

  const toast = useCallback((text: string, tone: Tone = 'ok') => {
    const id = nextId++
    setToasts((list) => [...list, { id, text, tone }])
    setTimeout(() => setToasts((list) => list.filter((x) => x.id !== id)), tone === 'error' ? 7000 : 4000)
  }, [])

  const confirm = useCallback((o: ConfirmOptions) => new Promise<string | null>((resolve) => {
    settle.current = resolve
    setValue('')
    setAsk(o)
    requestAnimationFrame(() => dialog.current?.showModal())
  }), [])

  const close = (result: string | null) => {
    settle.current(result)
    settle.current = () => {}
    dialog.current?.close()
  }
  const valid = !ask?.input || value.trim().length >= (ask.input.minLength ?? 1)

  return (
    <Ctx.Provider value={{ toast, confirm }}>
      {children}
      <dialog ref={dialog} className="confirm-dialog" aria-labelledby="confirm-title" onClose={() => { settle.current(null); setAsk(null) }}>
        {ask && (
          <form method="dialog" onSubmit={(e) => { e.preventDefault(); if (valid) close(value.trim()) }}>
            <h2 id="confirm-title">{ask.title}</h2>
            {ask.body && <p className="muted">{ask.body}</p>}
            {ask.input && (
              <label>{ask.input.label}
                <input autoFocus value={value} onChange={(e) => setValue(e.target.value)} minLength={ask.input.minLength} maxLength={500} required />
              </label>
            )}
            <div className="row-actions">
              <button type="button" className="btn-small" onClick={() => close(null)}>{t('cancel')}</button>
              <button className={ask.danger ? 'btn-primary btn-danger' : 'btn-primary'} disabled={!valid} autoFocus={!ask.input}>{ask.ok}</button>
            </div>
          </form>
        )}
      </dialog>
      <div className="toast-region" role="status" aria-live="polite">
        {toasts.map((x) => <div key={x.id} className={`toast ${x.tone}`}>{x.text}</div>)}
      </div>
    </Ctx.Provider>
  )
}

export function useFeedback(): Feedback {
  const v = useContext(Ctx)
  if (!v) throw new Error('useFeedback outside FeedbackProvider')
  return v
}

/** Grey bars where rows will appear; screen readers hear "Loading". */
export function Loading({ rows = 3 }: { rows?: number }) {
  const { t } = useI18n()
  return (
    <div className="skeleton-list pad" role="status">
      <span className="sr-only">{t('loading')}</span>
      {Array.from({ length: rows }, (_, i) => <div key={i} className="skeleton" />)}
    </div>
  )
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const { t } = useI18n()
  return (
    <div className="error-state pad" role="alert">
      <p className="form-error">{message}</p>
      {onRetry && <button type="button" className="btn-small" onClick={onRetry}>{t('retry')}</button>}
    </div>
  )
}

function Crashed() {
  const { t } = useI18n()
  return (
    <main className="page error-state" role="alert">
      <h1>{t('crashTitle')}</h1>
      <p className="muted">{t('crashBody')}</p>
      <button type="button" className="btn-primary" onClick={() => location.reload()}>{t('reload')}</button>
    </main>
  )
}

/** Remount it with a new key (the path) so moving to another page clears the error. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() { return this.state.failed ? <Crashed /> : this.props.children }
}
