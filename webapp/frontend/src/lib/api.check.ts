// Self-check: node src/lib/api.check.ts. Two copies of the module act as two tabs with one cookie and one server.
const eq = (got: unknown, want: unknown, what: string) => { if (got !== want) throw new Error(`${what}: got ${got}, want ${want}`) }

// Browser side: one lock queue for all tabs. Server side: a token works once, as in routers/auth.py.
let queue: Promise<unknown> = Promise.resolve()
const locks = { request: (_: string, ask: () => Promise<unknown>) => { const turn = queue.then(ask); queue = turn.catch(() => null); return turn } }
Object.defineProperty(globalThis, 'navigator', { value: { locks }, configurable: true })

let cookie = 1, valid = 1, alive = true, offline = false, account = 'a'
globalThis.fetch = async () => {
  const sent = cookie
  await new Promise((r) => setTimeout(r, 5))
  if (offline) throw new TypeError('offline')
  if (sent !== valid) alive = false  // sent twice: the server ends the session
  if (!alive) return new Response('{}', { status: 401 })
  valid = sent + 1
  await new Promise((r) => setTimeout(r, 5))
  cookie = valid
  return Response.json({ access_token: 'x', expires_in: 600, user: { id: account } })
}

const tab = (n: number): Promise<typeof import('./api.ts')> => import(`./api.ts?tab=${n}`)
const [a, b] = [await tab(1), await tab(2)]
const both = () => Promise.all([a.refreshSession(), b.refreshSession()])

eq((await both()).filter(Boolean).length, 2, 'both tabs keep the session')
eq(a.refreshSession(), a.refreshSession(), 'one request for many callers in a tab')
await a.refreshSession()

offline = true
const lost = await Promise.allSettled([a.refreshSession(), b.refreshSession()])
eq(lost.every((r) => r.status === 'rejected'), true, 'offline ends nothing, and the second tab is not stuck')
offline = false
eq((await both()).filter(Boolean).length, 2, 'both go on when the network is back')

account = 'b'
eq(await a.refreshSession(), null, 'the tab stops when another account took over the session')
account = 'a'

alive = false  // signed out in another tab
eq((await both()).filter(Boolean).length, 0, 'signed out once means signed out in both')

Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true })
alive = true
eq((await a.refreshSession())?.id, 'a', 'still works without Web Locks')
console.log('api checks passed')
