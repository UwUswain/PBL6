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
