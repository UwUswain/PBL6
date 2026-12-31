/** Avatar letters: first letter of the first and last word, upper case, without Vietnamese marks (Đ → D).
 *  A leading title such as "BS." is skipped. '' when the name has no letters, so the page shows the person icon instead. */
export function initials(name: string | null | undefined): string {
  const [first = '', ...rest] = (name ?? '').replace(/^(\s*\p{L}{1,4}\.)+/u, '').normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'D').toUpperCase().match(/\p{L}+/gu) ?? []
  return first.charAt(0) + (rest.pop() ?? '').charAt(0)
}

/** Whole years from a yyyy-mm-dd birth date to today (yyyy-mm-dd, local); null when there is no date or it is after today. */
export function ageOn(dob: string | null, today: string): number | null {
  if (!dob) return null
  const [y, m, d] = dob.split('-').map(Number), [ty, tm, td] = today.split('-').map(Number)
  const age = ty - y - (tm < m || (tm === m && td < d) ? 1 : 0)
  return age >= 0 ? age : null
}

/** The 9 digits of a server-issued patient code (8 random digits, no leading 0, a Luhn check digit), typed with or
 *  without spaces and dashes; null for anything else. Same rule as the backend's app/patient_code.py. */
export function issuedCode(text: string): string | null {
  const s = text.replace(/[\s-]/g, '')
  if (!/^[1-9][0-9]{8}$/.test(s)) return null
  let sum = 0
  for (let i = 0; i < 9; i++) {
    const d = Number(s[8 - i]) * (i % 2 ? 2 : 1)  // from the right: the check digit as is, every second one doubled
    sum += d > 9 ? d - 9 : d
  }
  return sum % 10 === 0 ? s : null
}

/** Issued codes read 3-3-3 (482 910 379); codes typed by doctors before them (BN001) stay as they are. */
export const showCode = (code: string) => (issuedCode(code) === code ? `${code.slice(0, 3)} ${code.slice(3, 6)} ${code.slice(6)}` : code)

/** Nine digits that cannot be an issued code: probably one digit mistyped. Only a hint once nothing matched. */
export const mistypedCode = (q: string) => /^[0-9]{9}$/.test(q.replace(/[\s-]/g, '')) && !issuedCode(q)
