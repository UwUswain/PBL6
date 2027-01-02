/** Plain dates (no time of day, so no time-zone shift): yyyy-mm-dd as the API sends them, dd/mm/yyyy as people type them. */

/** Today in Vietnam, yyyy-mm-dd. The server checks "not after today" in that zone, where the day turns at 17:00 UTC. */
export const todayVN = (now = new Date()) => now.toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' })

/** What was typed, tidied on each key: digits get their slashes (01021990 → 01/02/1990); dots and dashes become
 *  slashes, and a date typed with its own slashes (1/2/1990) is left as typed. */
export function tidyDate(raw: string): string {
  const s = raw.replace(/[.-]/g, '/').replace(/[^\d/]/g, '').slice(0, 10)
  const parts = s.split('/')
  if (parts.length > 3 || parts.slice(0, -1).some((p) => p.length !== 2)) return s
  const d = parts.join('').slice(0, 8)
  return [d.slice(0, 2), d.slice(2, 4), d.slice(4)].filter(Boolean).join('/')
}

/** dd/mm/yyyy (or d/m/yyyy) to yyyy-mm-dd; null unless that day exists (31/02 and 29/02/2023 do not). */
export function parseDate(text: string): string | null {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text.trim())
  if (!m) return null
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const t = new Date(0)
  t.setUTCFullYear(y, mo - 1, d)  // not Date.UTC, which reads years 0-99 as 1900-1999
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d) return null
  return `${m[3]}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

export const formatDate = (iso: string | undefined) => (iso ? iso.split('-').reverse().join('/') : '')

/** Why a typed date cannot be used; '' when it can, and for an empty field. */
export function dateProblem(text: string, min?: string, max?: string): '' | 'invalid' | 'min' | 'max' {
  if (!text.trim()) return ''
  const iso = parseDate(text)
  return !iso ? 'invalid' : min && iso < min ? 'min' : max && iso > max ? 'max' : ''
}

const utc = (iso: string) => new Date(`${iso}T00:00:00Z`)
const iso = (t: Date) => t.toISOString().slice(0, 10)

export function addDays(day: string, n: number): string {
  const t = utc(day)
  t.setUTCDate(t.getUTCDate() + n)
  return iso(t)
}

/** Same day n months on, or that month's last day (31/01 + 1 month = 28 or 29/02). */
export function addMonths(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number)
  const last = new Date(Date.UTC(y, m + n, 0)).getUTCDate()
  return iso(new Date(Date.UTC(y, m - 1 + n, Math.min(d, last))))
}

/** 0 for Monday … 6 for Sunday: weeks start on Monday in Vietnam. */
export const weekday = (day: string) => (utc(day).getUTCDay() + 6) % 7

/** One month as yyyy-mm-dd, with nulls before the 1st so that each row of 7 is a Monday-to-Sunday week. */
export function monthDays(day: string): (string | null)[] {
  const first = `${day.slice(0, 8)}01`
  const days: (string | null)[] = Array(weekday(first)).fill(null)
  for (let d = first; d.slice(0, 7) === first.slice(0, 7); d = addDays(d, 1)) days.push(d)
  return days
}
