// Self-check for publicUrl.ts. Run: node src/lib/publicUrl.check.ts  (Node >= 23 runs TypeScript directly)
import { publicLink, publicOrigin, signInPath } from './publicUrl.ts'

function eq(actual: unknown, expected: unknown, what: string) {
  if (actual !== expected) throw new Error(`${what}: got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`)
}

const FUNNEL = 'https://pbl6.example-tail.ts.net'
eq(publicOrigin(undefined, FUNNEL), FUNNEL, 'no PUBLIC_URL: the https page address')
eq(publicOrigin('', FUNNEL), FUNNEL, 'empty PUBLIC_URL counts as none')
eq(publicOrigin('https://stroke.example.org', FUNNEL), 'https://stroke.example.org', 'a valid PUBLIC_URL wins')
eq(publicOrigin('https://stroke.example.org/some/path', FUNNEL), 'https://stroke.example.org', 'only the origin of PUBLIC_URL')
eq(publicOrigin('http://stroke.example.org', FUNNEL), FUNNEL, 'plain-http PUBLIC_URL is skipped')
eq(publicOrigin('not a url', FUNNEL), FUNNEL, 'a broken PUBLIC_URL is skipped')
eq(publicOrigin(undefined, 'http://127.0.0.1:5194'), null, 'local preview: no QR')
eq(publicOrigin(undefined, 'http://localhost:8080'), null, 'localhost over http')
eq(publicOrigin(undefined, 'https://localhost'), null, 'localhost has no dot')
eq(publicOrigin(undefined, 'https://192.168.1.20'), null, 'an IP address')
eq(publicOrigin(undefined, 'https://[::1]'), null, 'an IPv6 address')
eq(publicOrigin(undefined, 'http://pbl6.example-tail.ts.net'), null, 'a public name over plain http')
eq(publicOrigin('https://10.0.0.5', 'http://127.0.0.1'), null, 'neither is usable')
// Cases from the old e2e/login_url_check.mjs guard, kept: whitespace, ports on IPs, CGNAT, a bare name, a placeholder.
for (const v of ['   ', 'https://10.0.0.2:8443', 'https://100.101.102.103', 'https://webapp', 'https://<machine>.<tailnet>.ts.net', 'https://demo.example.ts.net/x?y=1#z'])
  eq(publicOrigin(v, 'http://127.0.0.1'), v.startsWith('https://demo') ? 'https://demo.example.ts.net' : null, `PUBLIC_URL ${v}`)

eq(publicLink('/', undefined, FUNNEL), `${FUNNEL}/`, 'result report QR: the home page')
eq(publicLink(signInPath('bn-demo001'), undefined, FUNNEL), `${FUNNEL}/login?u=bn-demo001`, 'access slip QR')
eq(publicLink('/', undefined, 'http://127.0.0.1:5194'), null, 'no link without a public origin')
eq(signInPath('bn-a.b_c'), '/login?u=bn-a.b_c', 'allowed username characters stay readable')
eq(signInPath('a&b=c'), '/login?u=a%26b%3Dc', 'anything else is encoded')

console.log('publicUrl.check: all passed')
