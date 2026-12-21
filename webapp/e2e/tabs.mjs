// #25 / #37: tabs of one browser renewing the session, with real headless Edge or Chrome tabs.
// node webapp/e2e/tabs.mjs [stack port, default 8091] [only these checks, e.g. 1,3]
// A proxy on port 8095 sits between the tabs and the stack and can delay, drop or hang the renewal. See README.md.
import http from 'node:http'; import { spawn } from 'node:child_process'; import { readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'; import { dirname, join } from 'node:path'; import { fileURLToPath } from 'node:url'
const TARGET = Number(process.argv[2] ?? 8091), ONLY = process.argv[3], P = 8095, WEB = `http://127.0.0.1:${P}`, port = 9455
const FIX = join(dirname(fileURLToPath(import.meta.url)), 'fixtures'), e = process.env
const env = { DOC_PW: e.PBL6_PW, ADMIN_PW: e.PBL6_ADMIN_PW }, DOC = e.PBL6_USER, DOC2 = e.PBL6_USER2, ADMIN = e.PBL6_ADMIN ?? 'admin'
if (!DOC || !DOC2 || !env.DOC_PW || !env.ADMIN_PW) throw new Error('set PBL6_USER, PBL6_USER2, PBL6_PW, PBL6_ADMIN_PW (README.md)')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); let ok = 0, n = 0
const check = (name, v, info = '') => { n++; if (v) ok++; console.log(`${v ? 'PASS' : 'FAIL'}  ${name}${info !== '' ? '  -- ' + info : ''}`) }
// ---- proxy
const S = { before: 0, after: 0, how: null, expired: new Set(), seen: new Set(), log: [], busy: 0, peak: 0 }
http.createServer((q, r) => {
  const chunks = []; q.on('data', (c) => chunks.push(c)); q.on('end', async () => {
    const ref = q.url.endsWith('/auth/refresh'), tok = q.headers.authorization; let gone = false; r.on('close', () => { if (!r.writableEnded) gone = true })
    if (tok) { if (S.expired.has(tok)) { r.writeHead(401, { 'content-type': 'application/json' }); return r.end('{"detail":"Token expired"}') } S.seen.add(tok) }
    const entry = { t: Date.now(), code: null }
    if (ref) { S.log.push(entry); S.busy++; S.peak = Math.max(S.peak, S.busy) }
    const done = () => { if (ref) { S.busy--; entry.end = Date.now() } }
    const how = ref ? S.how : null, after = ref ? S.after : 0
    if (ref && S.before) await sleep(S.before)
    if (how === 'drop') { entry.code = 'drop'; done(); return q.socket.destroy() }
    if (how === 'hang') { while (!gone) await sleep(100); entry.code = 'hang'; return done() }
    if (gone) { entry.code = 'closed before the server'; return done() }
    const f = http.request({ host: '127.0.0.1', port: TARGET, path: q.url, method: q.method, headers: q.headers }, (a) => { const b = []; a.on('data', (c) => b.push(c)); a.on('end', async () => { entry.code = a.statusCode; if (/auth\/(refresh|login)$/.test(q.url) && a.statusCode === 200) S.seen.add('Bearer ' + JSON.parse(Buffer.concat(b)).access_token); if (after) await sleep(after); if (gone) entry.code += ' answer lost'; done(); if (!gone) { r.writeHead(a.statusCode, a.headers); r.end(Buffer.concat(b)) } }) })
    f.on('error', () => { done(); r.destroy() }); f.end(Buffer.concat(chunks)) })
}).listen(P)
const expire = () => { for (const t of S.seen) S.expired.add(t) }, reset = () => { Object.assign(S, { before: 0, after: 0, how: null, log: [], peak: 0 }) }, codes = () => S.log.map((e) => e.code).join(',')
// ---- API, straight to the stack
const api = async (m, p, t, b) => { const r = await fetch(`http://127.0.0.1:${TARGET}/api/v1${p}`, { method: m, headers: { ...(b && !(b instanceof FormData) ? { 'content-type': 'application/json' } : {}), ...(t ? { authorization: 'Bearer ' + t } : {}) }, body: b instanceof FormData ? b : b && JSON.stringify(b) }); const x = await r.text(); if (!r.ok) throw new Error(`${m} ${p} ${r.status} ${x}`); return x ? JSON.parse(x) : null }
// ---- Edge
const prof = join(tmpdir(), 'pbl6-e2e-tabs-' + Date.now())
const proc = spawn(e.BROWSER ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, '--no-first-run', '--window-size=1600,1000', 'about:blank'], { stdio: 'ignore' })
const J = JSON.stringify, dev = (p, o) => fetch(`http://127.0.0.1:${port}/json/${p}`, o)
for (let i = 0; i < 80; i++) { await sleep(250); try { await dev('list'); break } catch { /* not up */ } }
async function tab(url) {
  const t = await (await dev(`new?${encodeURIComponent(url)}`, { method: 'PUT' })).json(), ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => ws.addEventListener('open', r, { once: true }))
  let id = 0; const w = new Map(); ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id) w.get(m.id)?.(m); else if (m.method === 'Page.javascriptDialogOpening') send('Page.handleJavaScriptDialog', { accept: true }) })
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; w.set(i, r); ws.send(J({ id: i, method, params })) })
  const p = { send, async eval(x) { const r = (await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true })).result; if (r?.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description); return r?.result?.value },
    async until(x, ms = 60000) { const e = Date.now() + ms; while (Date.now() < e) { try { if (await p.eval(x)) return true } catch { /* loading */ } await sleep(150) } return false },
    go: (u) => send('Page.navigate', { url: WEB + u }), path: () => p.eval('location.pathname'), close: () => dev('close/' + t.id) }
  await send('Page.enable'); await send('Page.setWebLifecycleState', { state: 'active' }); return p
}
const signedIn = (p) => p.eval(`location.pathname !== '/login' && !!document.querySelector('a[href="/doctor/review"]')`)
const login = (p, u) => p.eval(`fetch('/api/v1/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:${J(J({ username: u, password: env.DOC_PW }))}}).then(r=>r.status)`)
// A press on the menu makes the app call the API; with expired tokens that means a renewal
const press = (p) => p.eval(`(()=>{const h=location.pathname==='/doctor/review'?'/doctor':'/doctor/review';document.querySelector('a[href="'+h+'"]').click()})()`)
const open = async (k) => { const l = []; for (let i = 0; i < k; i++) { const p = await tab(WEB + '/doctor'); await p.until(`!!document.querySelector('a[href="/doctor/review"]')||location.pathname==='/login'`); l.push(p); await sleep(300) } return l }
const closeAll = async (l) => { for (const p of l) await p.close().catch(() => {}); await sleep(500) }
const first = await tab(WEB + '/login'); await sleep(1000)
const fresh = async (k) => { reset(); const s = await login(first, DOC); if (s !== 200) throw new Error('login ' + s); const l = await open(k); await sleep(500); reset(); return l }
const want = (x) => !ONLY || ONLY.split(',').includes(x)
try {
  if (want('1')) for (const k of [2, 5]) { let good = 0, peak = 0, sent = 0; const R = k === 2 ? 6 : 2; for (let i = 0; i < R; i++) { const l = await fresh(k); S.before = 60; S.after = 60; expire(); await Promise.all(l.map(press)); await sleep(2500 + k * 300); const s = await Promise.all(l.map(signedIn)); if (s.every(Boolean) && S.log.every((e) => e.code === 200)) good++; peak = Math.max(peak, S.peak); sent += S.log.length; await closeAll(l) } check(`1 ${k} tabs renew at the same moment, ${R} rounds: all stay signed in`, good === R && peak === 1 && sent === k * R, `${good}/${R}, at most ${peak} at a time, ${sent} renewals`) }
  if (want('2')) {
    let [a, b] = await fresh(2); S.before = 3000; expire(); await press(a); await sleep(400); await press(b); await sleep(600); const waiting = S.log.length; await a.close(); S.before = 0; await sleep(4500)
    check('2 the tab that renews is closed before the server got it: the other one goes on', waiting === 1 && await signedIn(b), `sent while waiting: ${waiting}; ${codes()}`); await closeAll([b]);
    [a, b] = await fresh(2); S.after = 3000; expire(); await press(a); await sleep(400); await press(b); await sleep(900); S.after = 0; await a.close(); await sleep(4500)
    console.log(`INFO  2b closed after the server renewed, answer never arrived: other tab ${await signedIn(b) ? 'goes on' : 'is signed out'}  -- ${codes()}`); await closeAll([b]) }
  if (want('3')) {
    let [a, b] = await fresh(2); await b.eval(`[...document.querySelectorAll('button')].find(x=>x.textContent==='Đăng xuất').click()`); await b.until(`location.pathname==='/login'`, 8000); await press(a).catch(() => {}); const out = await a.until(`location.pathname==='/login'`, 8000)  // #45 tells the other tabs at once: nothing left to press
    check('3 signed out in one tab: the other follows at once or at its next action', out && (await b.path()) === '/login', codes()); await closeAll([a, b]);
    [a, b] = await fresh(2); S.before = 1500; expire(); await press(a); await sleep(300); await b.eval(`[...document.querySelectorAll('button')].find(x=>x.textContent==='Đăng xuất').click()`); await sleep(4000); await press(a).catch(() => {}); const out2 = await a.until(`location.pathname==='/login'`, 8000)
    check('3 signed out while the other tab is renewing: no session comes back', out2 && (await b.path()) === '/login', codes()); await closeAll([a, b]) }
  if (want('4')) {
    let [a, b] = await fresh(2); S.how = 'drop'; expire(); await Promise.all([press(a), press(b)]); await sleep(1500); const s = [await signedIn(a), await signedIn(b)], c = codes(); S.how = null; await Promise.all([press(a), press(b)]); await sleep(2500)
    check('4 no network: nobody is signed out', s.every(Boolean), c); check('4 network back: both go on', await signedIn(a) && await signedIn(b), codes()); await closeAll([a, b]);
    [a, b] = await fresh(2); S.how = 'hang'; expire(); const t0 = Date.now(); await press(a); await sleep(500); await press(b); await sleep(2000); const w = S.log.length; S.how = null; while (S.log.length < 2 && Date.now() - t0 < 60000) await sleep(200); const s1 = Math.round((Date.now() - t0) / 1000); await sleep(1500); await press(a); await sleep(2500)
    check('4 no answer: the first tab gives up after 30 s, then the second renews; both signed in', w === 1 && s1 >= 29 && s1 <= 33 && await signedIn(a) && await signedIn(b), `${s1} s, ${codes()}`); await closeAll([a, b]) }
  if (want('5')) {
    const [a, b] = await fresh(2); const ad = (await api('POST', '/auth/login', null, { username: ADMIN, password: env.ADMIN_PW })).access_token, u = (await api('GET', '/admin/users', ad)).find((x) => x.username === DOC)
    await api('PATCH', `/admin/users/${u.id}`, ad, { is_active: false }); expire(); await Promise.all([press(a), press(b)]); const o = await Promise.all([a, b].map((p) => p.until(`location.pathname==='/login'`, 8000))); await api('PATCH', `/admin/users/${u.id}`, ad, { is_active: true })
    check('5 account disabled by the admin: both tabs signed out', o.every(Boolean), codes()); await closeAll([a, b])
    const [c] = await fresh(1); await c.send('Network.deleteCookies', { name: 'x' }); await c.send('Network.clearBrowserCookies'); expire(); await press(c); check('5 no valid token at all: signed out', await c.until(`location.pathname==='/login'`, 8000), codes()); await closeAll([c]) }
  if (want('6')) { const [a] = await fresh(1); await login(first, DOC2); reset(); expire(); await press(a); const o = await a.until(`location.pathname==='/login'`, 8000); const [b] = await open(1)
    check('6 another account signed in from another tab: the first tab stops, it does not act as that account', o, codes()); check('6 the new account keeps its session', await signedIn(b)); await closeAll([a, b]) }
  if (want('7')) {
    const t = (await api('POST', '/auth/login', null, { username: DOC, password: env.DOC_PW })).access_token, form = (f) => { const d = new FormData(); d.append('file', new Blob([readFileSync(join(FIX, f))]), f); return d }
    const pt = await api('POST', '/patients', t, { code: 'ZZTEST-TABS-' + Date.now().toString(36) }), c = await api('POST', `/patients/${pt.id}/cases`, t, { notes: 'two tabs' }); for (const m of ['dwi', 'adc']) await api('PUT', `/cases/${c.id}/volumes/${m}`, t, form('RAS_dwi.nii.gz')); const get = () => api('GET', `/cases/${c.id}`, t); await api('POST', `/cases/${c.id}/jobs`, t, { model_name: 'dual_segresnet_v4' }); for (let i = 0; i < 90 && !(await get()).masks.length; i++) await sleep(1000); await api('POST', `/cases/${c.id}/masks`, t, form('RAS_mask.nii.gz')); for (let i = 0; i < 60 && (await get()).masks[0].stats?.pending; i++) await sleep(1000)
    const [a, b] = await fresh(2); await a.send('Page.bringToFront'); await a.send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 950, deviceScaleFactor: 1, mobile: false }); await a.go(`/doctor/cases/${c.id}`); await a.until(`!!document.querySelector('.vw canvas') && !document.querySelector('.vw-status')`, 90000); await sleep(2000)
    await a.eval(`[...document.querySelectorAll('button')].find(x=>x.textContent.includes('Sửa vùng khoanh')&&!x.disabled).click()`); const ml = () => a.eval(`Number(document.querySelector('.edit-bar .live')?.textContent.match(/([\\d.,]+)\\s*mL/)?.[1].replace(',','.'))`); await a.until(`/mL/.test(document.querySelector('.edit-bar .live')?.textContent??'')`)
    const r = await a.eval(`(()=>{const c=document.querySelector('.vw canvas').getBoundingClientRect();return [c.x,c.y,c.width,c.height]})()`), x = r[0] + r[2] * .2, y = r[1] + r[3] * .75, m0 = await ml(), mouse = (type, X, Y, more = {}) => a.send('Input.dispatchMouseEvent', { type, x: X, y: Y, ...more })
    await mouse('mouseMoved', x, y); await mouse('mousePressed', x, y, { button: 'left', buttons: 1, clickCount: 1 }); for (let k = 1; k <= 12; k++) await mouse('mouseMoved', x + 4 * k, y + k, { button: 'left', buttons: 1 }); await mouse('mouseReleased', x + 48, y + 12, { button: 'left', clickCount: 1 }); await sleep(600); const m1 = await ml()
    reset(); S.before = 100; S.after = 100; expire(); await Promise.all([a.eval(`[...document.querySelectorAll('.edit-bar button')].find(x=>x.textContent.includes('Lưu thành')).click()`), press(b)]); await sleep(5000); for (let i = 0; i < 60 && (await get()).masks[0].stats?.pending; i++) await sleep(1000); const k = (await get()).masks
    check('7 saving a drawing while another tab renews: saved once, nothing lost', m1 > m0 && k.length === 3 && Math.abs(k[0].stats.volume_ml - m1) <= .005 && await signedIn(b), `${m0} -> ${m1} mL, saved ${k[0].stats.volume_ml}, ${k.length} versions, ${codes()}`); await closeAll([a, b]) }
  if (want('dbg')) { const l = await fresh(3); console.log('seen', S.seen.size, 'expired', S.expired.size); expire(); console.log(S.expired.size); for (const p of l) { await press(p); await sleep(1500); console.log(await p.path(), await p.eval('document.visibilityState'), codes(), S.log.length) } }
} catch (e) { n++; console.log('ERROR', e.stack) } finally { proc.kill(); await sleep(1500); try { rmSync(prof, { recursive: true, force: true }) } catch { /* still closing */ } console.log(`${ok}/${n} passed`); process.exit() }
