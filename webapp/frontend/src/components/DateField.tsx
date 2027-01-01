// One date field for the whole app: typed as DD/MM/YYYY (the quick way, above all for birth dates), with a calendar
// to pick from instead. The API side stays yyyy-mm-dd.
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'

import { addDays, addMonths, dateProblem, formatDate, monthDays, parseDate, tidyDate, todayVN, weekday } from '../lib/date'
import { useI18n } from '../lib/i18n'

/** value/onChange: yyyy-mm-dd, '' for an empty field. min/max are each field's own rule. A typed day that does not
 *  exist or is out of bounds never reaches onChange (so it can never be saved as "no date"): the field says why
 *  under itself and reports itself invalid, which stops the form around it from submitting. */
export default function DateField({ label, value, onChange, min, max, disabled, hint, className }: {
  label: string
  value: string
  onChange: (value: string) => void
  min?: string
  max?: string
  disabled?: boolean
  hint?: string
  className?: string
}) {
  const { t, lang } = useI18n()
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const pop = useRef<HTMLDivElement>(null)
  const [text, setText] = useState(formatDate(value))
  const [seen, setSeen] = useState(value)
  if (value !== seen) {  // changed from outside (a calendar pick, "clear filters"): show it, unless the text already says it
    setSeen(value)
    if (parseDate(text) !== (value || null)) setText(formatDate(value))
  }
  const [touched, setTouched] = useState(!!value)  // a saved value that breaks the rule shows why at once
  const problem = dateProblem(text, min, max)
  const message = problem === 'invalid' ? t('dateInvalid')
    : problem === 'min' ? t('dateMin', { d: formatDate(min) }) : problem === 'max' ? t('dateMax', { d: formatDate(max) }) : ''
  useEffect(() => { input.current?.setCustomValidity(message) }, [message])

  function type(raw: string) {
    const s = tidyDate(raw)
    setText(s)
    if (!s) onChange('')
    else if (!dateProblem(s, min, max)) onChange(parseDate(s)!)
  }

  // Calendar. `focus` is the day the keyboard is on; the month shown is its month.
  const locale = lang === 'vi' ? 'vi-VN' : 'en-GB'
  const hi = max ?? '2100-12-31'
  const lo = min ?? `${Number(hi.slice(0, 4)) - 100}-01-01`  // only how far back the calendar goes, not a rule
  const clamp = (d: string) => (d < lo ? lo : d > hi ? hi : d)
  const [open, setOpen] = useState(false)
  const [focus, setFocus] = useState('')
  const keyMoved = useRef(false)

  function place() {
    const p = pop.current, r = input.current?.getBoundingClientRect()
    if (!p || !r) return
    if (innerWidth <= 480) { p.style.top = p.style.left = ''; return }  // the CSS makes it a sheet at the bottom
    const h = p.offsetHeight, w = p.offsetWidth
    p.style.top = `${r.bottom + 4 + h <= innerHeight ? r.bottom + 4 : Math.max(8, r.top - 4 - h)}px`
    p.style.left = `${Math.max(8, Math.min(r.left, innerWidth - w - 8))}px`
  }
  useLayoutEffect(() => {
    if (!open) return
    place()
    addEventListener('resize', place)
    addEventListener('scroll', place, true)  // the modal's own scroll too
    return () => { removeEventListener('resize', place); removeEventListener('scroll', place, true) }
  }, [open, focus])
  useEffect(() => {
    if (open && keyMoved.current) pop.current?.querySelector<HTMLElement>(`[data-day="${focus}"]`)?.focus()
    keyMoved.current = false
  }, [open, focus])

  function toggled(nowOpen: boolean) {
    if (nowOpen) {
      keyMoved.current = true
      setFocus(clamp(parseDate(text) ?? (value || todayVN())))
    } else if (pop.current?.contains(document.activeElement)) button.current?.focus()
    setOpen(nowOpen)
  }
  function pick(day: string) {
    setText(formatDate(day))
    onChange(day)
    setTouched(true)
    pop.current?.dispatchEvent(new Event('input', { bubbles: true }))  // a form dialog counts it as a change
    pop.current?.hidePopover()
  }
  function move(day: string) {
    keyMoved.current = true
    setFocus(clamp(day))
  }
  function key(e: KeyboardEvent) {
    const steps: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }
    const next = e.key in steps ? addDays(focus, steps[e.key])
      : e.key === 'PageUp' ? addMonths(focus, e.shiftKey ? -12 : -1) : e.key === 'PageDown' ? addMonths(focus, e.shiftKey ? 12 : 1)
      : e.key === 'Home' ? addDays(focus, -weekday(focus)) : e.key === 'End' ? addDays(focus, 6 - weekday(focus)) : ''
    if (!next) return
    e.preventDefault()
    move(next)
  }

  const year = Number(focus.slice(0, 4)), month = Number(focus.slice(5, 7))
  const today = todayVN()
  const selected = parseDate(text)
  const name = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString(locale, { dateStyle: 'full', timeZone: 'UTC' })
  const weekdays = [...Array(7)].map((_, i) => new Date(Date.UTC(2024, 0, 1 + i)).toLocaleDateString(locale, { weekday: 'short', timeZone: 'UTC' }))
  const shown = touched && !!message
  const described = [hint && `${id}-hint`, shown && `${id}-err`].filter(Boolean).join(' ') || undefined

  return (
    <>
      <label className={className}>
        <span id={`${id}-label`}>{label}</span>
        <span className="date-field">
          <input ref={input} value={text} onChange={(e) => type(e.target.value)} onBlur={() => setTouched(true)}
            onInvalid={(e) => { e.preventDefault(); setTouched(true); input.current?.focus() }}
            inputMode="numeric" autoComplete="off" placeholder="DD/MM/YYYY" maxLength={10} disabled={disabled}
            aria-labelledby={`${id}-label`} aria-describedby={described} aria-invalid={shown || undefined} />
          <button ref={button} type="button" className="btn-small date-open" popoverTarget={`${id}-cal`} disabled={disabled}
            aria-label={t('pickDate')} title={t('pickDate')} aria-haspopup="dialog" aria-expanded={open}>
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M7 3v3M17 3v3M4 9h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z" /></svg>
          </button>
        </span>
        {hint && <small id={`${id}-hint`} className="muted">{hint}</small>}
        {shown && <small id={`${id}-err`} className="field-error">{message}</small>}
      </label>
      <div ref={pop} id={`${id}-cal`} popover="auto" className="date-pop" role="dialog" aria-label={`${label}: ${t('pickDate')}`}
        onToggle={(e) => toggled((e.nativeEvent as ToggleEvent).newState === 'open')}>
        {open && focus && (
          <>
            <div className="date-pop-head">
              <button type="button" className="btn-small" aria-label={t('monthPrev')} title={t('monthPrev')}
                disabled={addMonths(focus, -1) < lo.slice(0, 8) + '01'} onClick={() => setFocus(clamp(addMonths(focus, -1)))}>‹</button>
              <select aria-label={t('month')} value={month} onChange={(e) => setFocus(clamp(addMonths(focus, Number(e.target.value) - month)))}>
                {[...Array(12)].map((_, i) => (
                  <option key={i} value={i + 1}>{new Date(Date.UTC(2024, i, 1)).toLocaleDateString(locale, { month: 'long', timeZone: 'UTC' })}</option>))}
              </select>
              <select aria-label={t('year')} value={year} onChange={(e) => setFocus(clamp(addMonths(focus, (Number(e.target.value) - year) * 12)))}>
                {[...Array(Number(hi.slice(0, 4)) - Number(lo.slice(0, 4)) + 1)].map((_, i) => {
                  const y = Number(hi.slice(0, 4)) - i
                  return <option key={y} value={y}>{y}</option>
                })}
              </select>
              <button type="button" className="btn-small" aria-label={t('monthNext')} title={t('monthNext')}
                disabled={addMonths(focus, 1).slice(0, 7) > hi.slice(0, 7)} onClick={() => setFocus(clamp(addMonths(focus, 1)))}>›</button>
            </div>
            <table className="date-grid" onKeyDown={key}>
              <thead><tr>{weekdays.map((w) => <th key={w} scope="col" abbr={w}>{w}</th>)}</tr></thead>
              <tbody>
                {[...Array(Math.ceil(monthDays(focus).length / 7))].map((_, r) => (
                  <tr key={r}>
                    {monthDays(focus).concat(Array(6).fill(null)).slice(r * 7, r * 7 + 7).map((day, c) => (
                      <td key={c}>{day && (
                        <button type="button" data-day={day} tabIndex={day === focus ? 0 : -1} disabled={day < lo || day > hi}
                          aria-label={name(day)} aria-pressed={day === selected} aria-current={day === today ? 'date' : undefined}
                          onClick={() => pick(day)}>{Number(day.slice(8))}</button>)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            {today >= lo && today <= hi && <button type="button" className="btn-small date-today" onClick={() => pick(today)}>{t('todayBtn')}</button>}
          </>
        )}
      </div>
    </>
  )
}
