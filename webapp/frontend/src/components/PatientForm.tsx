import { useState, type FormEvent } from 'react'

import type { Patient } from '../lib/api'
import { todayVN } from '../lib/date'
import { useErrorText } from '../lib/errors'
import { useI18n, type Key } from '../lib/i18n'
import DateField from './DateField'

const IDENTITY = ['full_name', 'date_of_birth', 'sex'] as const
const CONTACT = ['phone', 'email', 'address', 'emergency_name', 'emergency_phone'] as const
type Field = (typeof IDENTITY)[number] | (typeof CONTACT)[number]

const LABEL: Record<Field, Key> = {
  full_name: 'fullName', date_of_birth: 'dateOfBirth', sex: 'sex', phone: 'phone',
  email: 'email', address: 'address', emergency_name: 'emergencyName', emergency_phone: 'emergencyPhone',
}
const INPUT: Partial<Record<Field, Record<string, string | number | boolean>>> = {
  full_name: { maxLength: 200, autoComplete: 'off' },
  phone: { type: 'tel', pattern: '[0-9+ ().\\-]{6,20}' },
  email: { type: 'email', maxLength: 200 },
  address: { maxLength: 500 },
  emergency_name: { maxLength: 200 },
  emergency_phone: { type: 'tel', pattern: '[0-9+ ().\\-]{6,20}' },
}

/** Create or edit a patient (doctor, inside a FormDialog). mode "contact" is the patient's own portal: contact details only, on the page. */
export default function PatientForm({ initial, mode, submitLabel, onSubmit, onCancel }: {
  initial?: Partial<Patient>
  mode: 'create' | 'edit' | 'contact'
  submitLabel: string
  onSubmit: (body: Record<string, string | null>) => Promise<unknown>
  onCancel?: () => void
}) {
  const { t } = useI18n()
  const errText = useErrorText()
  const fields: Field[] = mode === 'contact' ? [...CONTACT] : [...IDENTITY, ...CONTACT]  // the server issues the code
  const [form, setForm] = useState<Record<string, string>>(
    () => Object.fromEntries(fields.map((k) => [k, String(initial?.[k] ?? '')])))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError('')
    setBusy(true)
    try {
      // Empty inputs clear the field; the API validates the rest.
      await onSubmit(Object.fromEntries(fields.map((k) => [k, form[k].trim() || null])))
    } catch (err) {
      setError(errText(err))
    } finally {
      setBusy(false)
    }
  }

  const set = (k: Field, v: string) => setForm({ ...form, [k]: v })
  return (
    <form className={mode === 'contact' ? 'card inline-form' : 'inline-form dialog-grid'} onSubmit={submit} aria-busy={busy}>
      {fields.map((k) => k === 'date_of_birth' ? (
        <DateField key={k} label={t(LABEL[k])} value={form[k]} onChange={(v) => set(k, v)} min="1900-01-01" max={todayVN()} />
      ) : (
        <label key={k} className={k === 'address' ? 'span-2' : undefined}>{t(LABEL[k])}
          {k === 'sex' ? (
            <select value={form.sex} onChange={(e) => set(k, e.target.value)}>
              <option value="">–</option>
              {(['M', 'F', 'O'] as const).map((s) => <option key={s} value={s}>{t(`sex${s}` as Key)}</option>)}
            </select>
          ) : (
            <input value={form[k]} onChange={(e) => set(k, e.target.value)} {...INPUT[k]} />
          )}
        </label>
      ))}
      {mode === 'create' && <p className="muted small span-all">{t('patientCodeHint')}</p>}
      {error && <p className="form-error span-all" role="alert">{error}</p>}
      <div className="row-actions dialog-actions span-all">
        {onCancel && <button type="button" className="btn-small" onClick={onCancel} disabled={busy}>{t('cancel')}</button>}
        <button className="btn-primary" disabled={busy}>{busy ? t('saving') : submitLabel}</button>
      </div>
    </form>
  )
}

/** Read-only details, same field order as the form. */
export function PatientInfo({ patient }: { patient: Patient }) {
  const { t } = useI18n()
  const value = (k: Field) => {
    const v = patient[k]
    if (!v) return '–'
    if (k === 'sex') return t(`sex${v}` as Key)
    if (k === 'date_of_birth') return String(v).split('-').reverse().join('/')  // a plain date: no time-zone shift
    return String(v)
  }
  return (
    <dl className="info-grid">
      {[...IDENTITY, ...CONTACT].map((k) => (
        <div key={k}><dt className="muted small">{t(LABEL[k])}</dt><dd>{value(k)}</dd></div>
      ))}
    </dl>
  )
}
