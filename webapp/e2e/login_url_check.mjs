// Checks the QR code address rule in StudyReport.tsx (no test runner in the frontend). Run: node webapp/e2e/login_url_check.mjs
// It runs the LOGIN_URL expression itself, read from the source, against configured values.
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const src = readFileSync(new URL('../frontend/src/pages/doctor/StudyReport.tsx', import.meta.url), 'utf8')
const body = src.match(/const LOGIN_URL = \(\(\) => \{([\s\S]*?)\n\}\)\(\)/)[1].replace('import.meta.env.VITE_PUBLIC_URL', 'v')
const f = new Function('v', body)
const cases = [
  ['https://demo.example.ts.net', 'https://demo.example.ts.net/login'],
  ['https://demo.example.ts.net/', 'https://demo.example.ts.net/login'],
  ['https://demo.example.ts.net/some/path?x=1', 'https://demo.example.ts.net/login'],
  [undefined, null], ['', null], ['   ', null], ['http://demo.example.ts.net', null],
  ['http://localhost:8080', null], ['https://localhost', null], ['https://127.0.0.1', null], ['https://192.168.1.5', null],
  ['https://10.0.0.2:8443', null], ['https://100.101.102.103', null], ['https://[::1]', null], ['https://webapp', null], ['not a url', null],
  ['https://<machine>.<tailnet>.ts.net', null],
]
for (const [v, want] of cases) { const got = f(v); assert.equal(got, want, `${v} -> ${got}`); console.log('PASS', JSON.stringify(v), '->', got) }
console.log(`guard: ${cases.length}/${cases.length} passed`)
