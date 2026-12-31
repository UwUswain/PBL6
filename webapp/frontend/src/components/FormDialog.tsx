// Add, edit and delete forms in a modal dialog. The form inside keeps what was typed when the API answers with an
// error; the dialog never closes on its own while the form saves, nor drops typed changes without asking.
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'

import { useErrorText } from '../lib/errors'
import { useI18n } from '../lib/i18n'
import { useFeedback } from './Feedback'

/** open/onClose are the parent's: it closes the dialog itself after a save. Esc, ✕ and the form's Cancel call the
 *  `cancel` given to children, which asks before dropping typed changes. A click on the backdrop does nothing. */
export default function FormDialog({ open, title, onClose, wide, children }: {
  open: boolean
  title: string
  onClose: () => void
  wide?: boolean
  children: (cancel: () => void) => ReactNode
}) {
  const { t } = useI18n()
  const fb = useFeedback()
  const ref = useRef<HTMLDialogElement>(null)
  const dirty = useRef(false)
  const asking = useRef(false)
  const id = useId()

  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) {
      dirty.current = false
      d.showModal()
      d.querySelector<HTMLElement>('input:not([type=hidden]):not(:disabled), select, textarea')?.focus()  // not the ✕
    } else if (!open && d.open) d.close()
  }, [open])

  const saving = () => !!ref.current?.querySelector('[aria-busy="true"]')
  async function cancel() {
    if (saving() || asking.current) return  // wait for the answer: the record may already be saved
    if (dirty.current) {
      asking.current = true
      const drop = await fb.confirm({ title: t('discardTitle'), body: t('discardBody'), ok: t('discard'), danger: true })
      asking.current = false
      if (drop === null) return
    }
    onClose()
  }

  return (
    <dialog ref={ref} className={wide ? 'form-dialog wide' : 'form-dialog'} aria-labelledby={id}
      onCancel={(e) => { e.preventDefault(); void cancel() }}
      onInput={() => { dirty.current = true }}
      onClose={() => {
        if (!open) return
        // The browser may close a modal on a second Esc whatever the page says: put it back unless nothing would be lost.
        if (dirty.current || saving()) { ref.current?.showModal(); void cancel() } else onClose()
      }}>
      {open && (
        <>
          <div className="form-dialog-head">
            <h2 id={id}>{title}</h2>
            <button type="button" className="btn-small" aria-label={t('close')} title={t('close')} onClick={() => void cancel()}>✕</button>
          </div>
          {children(cancel)}
        </>
      )}
    </dialog>
  )
}

/** Body of a delete dialog: what goes and what follows, a required reason, Cancel and the red button.
 *  The reason stays typed when the API refuses (a job still running, an approval to withdraw first). */
export function DeleteForm({ body, okLabel, onConfirm, onCancel }: {
  body: ReactNode
  okLabel: string
  onConfirm: (reason: string) => Promise<unknown>
  onCancel: () => void
}) {
  const { t } = useI18n()
  const errText = useErrorText()
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(e: FormEvent) {
    e.preventDefault()
    setError('')
    setBusy(true)
    try {
      await onConfirm(reason.trim())
    } catch (err) {
      setError(errText(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <form className="dialog-form" onSubmit={submit} aria-busy={busy}>
      <div className="muted">{body}</div>
      <label>{t('deleteReason')}
        <input value={reason} onChange={(e) => setReason(e.target.value)} minLength={3} maxLength={500} required />
      </label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="row-actions dialog-actions">
        <button type="button" className="btn-small" onClick={onCancel} disabled={busy}>{t('cancel')}</button>
        <button className="btn-primary btn-danger" disabled={busy || reason.trim().length < 3}>{busy ? t('deleting') : okLabel}</button>
      </div>
    </form>
  )
}
