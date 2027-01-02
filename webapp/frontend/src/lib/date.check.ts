// Self-check for date.ts. Run: node src/lib/date.check.ts  (Node >= 23 runs TypeScript directly)
import { addDays, addMonths, dateProblem, formatDate, monthDays, parseDate, tidyDate, todayVN, weekday } from './date.ts'

function eq(actual: unknown, expected: unknown, what: string) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${what}: got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`)
}

// Only days that exist, leap years included.
eq(parseDate('29/02/2000'), '2000-02-29', '2000 is a leap year (divisible by 400)')
eq(parseDate('29/02/2024'), '2024-02-29', '2024 is a leap year')
eq(parseDate('29/02/1900'), null, '1900 is not a leap year (divisible by 100)')
eq(parseDate('29/02/2023'), null, '2023 is not a leap year')
eq(parseDate('31/02/2024'), null, '31 February')
eq(parseDate('30/02/2024'), null, '30 February')
eq(parseDate('31/04/2024'), null, '31 April')
eq(parseDate('31/12/2024'), '2024-12-31', '31 December')
eq(parseDate('00/01/2024'), null, 'day 0')
eq(parseDate('01/13/2024'), null, 'month 13')
eq(parseDate('1/2/1990'), '1990-02-01', 'one-digit day and month')
eq(parseDate('05/09/0099'), '0099-09-05', 'year 99 stays 99, not 1999')
eq(parseDate('05/09/90'), null, 'two-digit year')
eq(parseDate('05/09/1990x'), null, 'trailing text')
eq(parseDate(''), null, 'empty')

// Empty is not wrong; wrong is never empty.
eq(dateProblem('', '1900-01-01', '2027-01-01'), '', 'an empty field is fine')
eq(dateProblem('  ', '1900-01-01', '2027-01-01'), '', 'spaces only count as empty')
eq(dateProblem('31/02/1990', '1900-01-01', '2027-01-01'), 'invalid', 'a day that does not exist')
eq(dateProblem('12/05', '1900-01-01', '2027-01-01'), 'invalid', 'half typed')
eq(dateProblem('05/05/1321', '1900-01-01', '2027-01-01'), 'min', 'year 1321')
eq(dateProblem('31/12/1899', '1900-01-01', '2027-01-01'), 'min', 'the day before the floor')
eq(dateProblem('01/01/1900', '1900-01-01', '2027-01-01'), '', 'the floor itself')
eq(dateProblem('01/01/2027', '1900-01-01', '2027-01-01'), '', 'today')
eq(dateProblem('02/01/2027', '1900-01-01', '2027-01-01'), 'max', 'tomorrow')
eq(dateProblem('05/05/1321'), '', 'no bounds given: any real day (the audit filter sets its own)')

// Typing.
eq(tidyDate('0'), '0', 'one digit')
eq(tidyDate('010'), '01/0', 'slash after the day')
eq(tidyDate('01021990'), '01/02/1990', 'digits only')
eq(tidyDate('010219901'), '01/02/1990', 'no ninth digit')
eq(tidyDate('01/02'), '01/02', 'the slash the field put there')
eq(tidyDate('01/021'), '01/02/1', 'typing on after it')
eq(tidyDate('01/'), '01', 'backspace over a trailing slash is not undone')
eq(tidyDate('1/2/1990'), '1/2/1990', 'own slashes kept')
eq(tidyDate('01.02.1990'), '01/02/1990', 'dots')
eq(tidyDate('01-02-1990'), '01/02/1990', 'dashes')
eq(tidyDate('ab01c02d1990'), '01/02/1990', 'letters dropped')
eq(formatDate('1990-02-01'), '01/02/1990', 'shown as DD/MM/YYYY')
eq(formatDate(''), '', 'empty shown empty')

// Today in Vietnam: the day turns at 17:00 UTC, not at midnight UTC.
eq(todayVN(new Date('2026-12-31T16:59:59Z')), '2026-12-31', '23:59:59 in Vietnam')
eq(todayVN(new Date('2026-12-31T17:00:00Z')), '2027-01-01', '00:00 in Vietnam')
eq(todayVN(new Date('2026-12-31T23:59:59Z')), '2027-01-01', 'still 31/12 in UTC')
eq(todayVN(new Date('2027-01-01T00:00:00Z')), '2027-01-01', 'midnight UTC changes nothing')
eq(todayVN(new Date('2024-02-28T17:00:00Z')), '2024-02-29', 'into a leap day')

// Calendar.
eq(addDays('2024-02-28', 1), '2024-02-29', 'leap day')
eq(addDays('2023-02-28', 1), '2023-03-01', 'no leap day')
eq(addDays('2027-01-01', -1), '2026-12-31', 'back over the year')
eq(addMonths('2024-01-31', 1), '2024-02-29', 'to the last day of a shorter month')
eq(addMonths('2024-03-15', -12), '2023-03-15', 'a year back')
eq(addMonths('2024-12-10', 1), '2025-01-10', 'over the year')
eq(weekday('2027-01-04'), 0, 'a Monday')
eq(weekday('2027-01-03'), 6, 'a Sunday')
eq(monthDays('2027-01-15').slice(0, 5), [null, null, null, null, '2027-01-01'], '1 January 2027 is a Friday')
eq(monthDays('2024-02-10').filter(Boolean).length, 29, 'February 2024 has 29 days')
eq(monthDays('1900-02-10').filter(Boolean).length, 28, 'February 1900 has 28 days')

console.log('date.check OK')
