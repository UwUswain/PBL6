// Self-check for patient.ts. Run: node src/lib/patient.check.ts  (Node >= 23 runs TypeScript directly)
import { ageOn, initials, issuedCode, mistypedCode, showCode } from './patient.ts'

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

// Patient codes: same answers as the backend (codes below come from app/patient_code.py new_code()).
for (const c of ['482910379', '238447155', '315801175', '229421300', '490878816', '100000009']) eq(issuedCode(c), c, `issued ${c}`)
for (const c of ['482910389', '238447156', '315801176', '229421301', '490878817']) eq(issuedCode(c), null, `last digit off ${c}`)
eq(issuedCode('482 910 379'), '482910379', 'spaces')
eq(issuedCode('482-910-379'), '482910379', 'dashes')
eq(issuedCode('482\u00a0910\u00a0379'), '482910379', 'no-break spaces from a copied slip')
eq(issuedCode('428910379'), null, 'two digits swapped')
eq(issuedCode('082910370'), null, 'a leading 0 is never issued')
eq(issuedCode('48291037'), null, 'eight digits')
eq(issuedCode('BN001'), null, 'old code')
eq(showCode('482910379'), '482 910 379', 'issued code shown 3-3-3')
eq(showCode('BN001'), 'BN001', 'old code shown as typed')
eq(showCode('123456789'), '123456789', 'old 9-digit code without a check digit stays as typed')
eq(mistypedCode('482 910 389'), true, 'one digit off')
eq(mistypedCode('482 910 379'), false, 'a valid code')
eq(mistypedCode('0905123'), false, 'part of a phone number')

console.log('patient.check OK')
