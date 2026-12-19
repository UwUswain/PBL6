import { useState, type FormEvent } from 'react'

import type { Patient } from '../lib/api'
import { useErrorText } from '../lib/errors'
import { useI18n, type Key } from '../lib/i18n'

const IDENTITY = ['full_name', 'date_of_birth', 'sex'] as const
const CONTACT = ['phone', 'email', 'address', 'emergency_name', 'emergency_phone'] as const
type Field = 'code' | (typeof IDENTITY)[number] | (typeof CONTACT)[number]

const LABEL: Record<Field, Key> = {
  code: 'patientCode', full_name: 'fullName', date_of_birth: 'dateOfBirth', sex: 'sex', phone: 'phone',
  email: 'email', address: 'address', emergency_name: 'emergencyName', emergency_phone: 'emergencyPhone',
}
const INPUT: Partial<Record<Field, Record<string, string | number | boolean>>> = {
  code: { pattern: '[A-Za-z0-9._\\-]+', required: true, maxLength: 50 },
  full_name: { maxLength: 200, autoComplete: 'off' },
  date_of_birth: { type: 'date' },
  phone: { type: 'tel', pattern: '[0-9+ ().\\-]{6,20}' },
  email: { type: 'email', maxLength: 200 },
  address: { maxLength: 500 },
  emergency_name: { maxLength: 200 },
  emergency_phone: { type: 'tel', pattern: '[0-9+ ().\\-]{6,20}' },
}

/** Create or edit a patient. mode "contact" is the patient's own portal: contact details only. */
export default function PatientForm({ initial, mode, submitLabel, onSubmit, onCancel }: {
  initial?: Partial<Patient>
  mode: 'create' | 'edit' | 'contact'
  submitLabel: string
  onSubmit: (body: Record<string, string | null>) => Promise<unknown>
  onCancel?: () => void
}) {
  const { t } = useI18n()
  const errText = useErrorText()
  const fields: Field[] = mode === 'contact' ? [...CONTACT] : [...(mode === 'create' ? ['code' as const] : []), ...IDENTITY, ...CONTACT]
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
    <form className="card inline-form" onSubmit={submit}>
      {fields.map((k) => (
        <label key={k} className={k === 'address' ? 'span-2' : undefined}>{t(LABEL[k])}
          {k === 'sex' ? (
            <select value={form.sex} onChange={(e) => set(k, e.target.value)}>
              <option value="">–</option>
              {(['M', 'F', 'O'] as const).map((s) => <option key={s} value={s}>{t(`sex${s}` as Key)}</option>)}
            </select>
          ) : (
            <input value={form[k]} onChange={(e) => set(k, e.target.value)} {...INPUT[k]}
              {...(k === 'date_of_birth' ? { max: new Date().toISOString().slice(0, 10) } : {})} />
          )}
        </label>
      ))}
      <div className="row-actions span-all">
        <button className="btn-primary" disabled={busy}>{busy ? t('saving') : submitLabel}</button>
        {onCancel && <button type="button" className="btn-small" onClick={onCancel}>{t('cancel')}</button>}
      </div>
      {mode === 'create' && <p className="muted small span-all">{t('patientCodeHint')}</p>}
      {error && <p className="form-error span-all" role="alert">{error}</p>}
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
