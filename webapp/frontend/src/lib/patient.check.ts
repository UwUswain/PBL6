// Self-check for patient.ts. Run: node src/lib/patient.check.ts  (Node >= 23 runs TypeScript directly)
import { ageOn, initials } from './patient.ts'

function eq(actual: unknown, expected: unknown, what: string) {
  if (actual !== expected) throw new Error(`${what}: got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`)
}

eq(initials('Nguyễn Văn A'), 'NA', 'first and last word')
eq(initials('Đặng Thị Ánh'), 'DA', 'marks dropped, Đ becomes D')
eq(initials('đỗ quang đạt'), 'DD', 'lower case, đ becomes D')
eq(initials('  Lê   Thị  Hoa '), 'LH', 'extra spaces')
eq(initials('Hòa'), 'H', 'one word gives one letter')
eq(initials('BS. Nguyễn Minh An'), 'NA', 'a leading title like BS. is skipped')
eq(initials('ThS.BS. Lê Thu Hà'), 'LH', 'several titles')
eq(initials('Chống Pháp Sư'), 'CS', 'no title')
eq(initials(''), '', 'empty name')
eq(initials(null), '', 'no name')
eq(initials('123 -'), '', 'no letters')

eq(ageOn('1960-05-10', '2026-12-24'), 66, 'birthday already passed this year')
eq(ageOn('1960-12-25', '2026-12-24'), 65, 'birthday tomorrow')
eq(ageOn('1960-12-24', '2026-12-24'), 66, 'birthday today')
eq(ageOn('2026-12-24', '2026-12-24'), 0, 'born today')
eq(ageOn('2027-01-01', '2026-12-24'), null, 'date after today')
eq(ageOn(null, '2026-12-24'), null, 'no date')

console.log('patient.check OK')
