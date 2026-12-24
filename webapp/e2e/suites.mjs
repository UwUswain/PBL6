// Browser and API checks of the web app. Usage: node webapp/e2e/suites.mjs <smoke|workspace|dual|float|savefail|status|portal>
// Drives Edge or Chrome headless over the DevTools protocol (no extra packages). Test data: patients ZZTEST-* and ISLES0002.
// Every setup starts an AI run: use the stub stack (README.md), never the app with a real model.
import { spawn } from 'node:child_process'
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const WEB = process.env.WEB ?? 'http://127.0.0.1:8091', B = WEB + '/api/v1'
const USER = process.env.PBL6_USER, PW = process.env.PBL6_PW
if (!USER || !PW) throw new Error('set PBL6_USER and PBL6_PW: a doctor account of the stack under test')
if (new URL(WEB).port === '8080' && !process.env.ALLOW_REAL_AI) throw new Error('8080 runs the real model; use the stub stack (README.md)')
const MODE = process.argv[2] ?? 'smoke'
const ORIENT = join(HERE, 'fixtures')  // synthetic 64x64x32 volume and a 5x5x5 cube
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const results = []
function check(name, ok, info = '') { results.push([name, !!ok]); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info !== '' ? '  -- ' + info : ''}`) }

// ---------- API ----------
async function login(username, password) {
  const r = await fetch(`${B}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password }) })
  if (!r.ok) throw new Error(`login ${username}: ${r.status}`)
  const j = await r.json()
  return { token: j.access_token, user: j.user }
}
function client(token) {
  const call = async (method, path, body, raw = false) => {
    const headers = { Authorization: `Bearer ${token}` }
    let payload = body
    if (body && !(body instanceof FormData)) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body) }
    const r = await fetch(B + path, { method, headers, body: payload })
    if (raw) return r
    const text = await r.text()
    if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${text.slice(0, 200)}`)
    return text ? JSON.parse(text) : null
  }
  return { get: (p, raw) => call('GET', p, undefined, raw), post: (p, b, raw) => call('POST', p, b, raw), put: (p, b) => call('PUT', p, b), status: async (m, p, b) => (await call(m, p, b, true)).status }
}
const fileForm = (path, name, note) => { const f = new FormData(); f.append('file', new Blob([readFileSync(path)]), name); if (note) f.append('note', note); return f }

async function waitCase(doc, caseId, pred, label, ms = 300000) {
  const t0 = Date.now()
  for (;;) {
    const c = await doc.get(`/cases/${caseId}`)
    if (pred(c)) return c
    if (Date.now() - t0 > ms) throw new Error('timeout: ' + label)
    await sleep(2000)
  }
}

/** Test patient + case: DWI/ADC = synthetic RAS volume, v1 = AI run, v2 = doctor mask (5x5x5 cube). */
async function setup(doc, ori = 'RAS') {
  const code = `ZZTEST-BSAFE-${Date.now().toString(36)}`
  const pt = await doc.post('/patients', { code })
  const c0 = await doc.post(`/patients/${pt.id}/cases`, { notes: 'B-safety test data' })
  for (const m of ['dwi', 'adc']) await doc.put(`/cases/${c0.id}/volumes/${m}`, fileForm(join(ORIENT, ori + '_dwi.nii.gz'), `${m}.nii.gz`))
  const models = await doc.get('/models')
  const model = models.find((m) => m.is_default && m.available) ?? models.find((m) => m.available)
  await doc.post(`/cases/${c0.id}/jobs`, { model_name: model.name })
  await waitCase(doc, c0.id, (c) => c.masks.length >= 1 && !c.jobs.some((j) => ['queued', 'running'].includes(j.state)), 'AI run')
  await doc.post(`/cases/${c0.id}/masks`, fileForm(join(ORIENT, ori + '_mask.nii.gz'), 'cube.nii.gz', 'test: 5x5x5 cube'))
  const c = await waitCase(doc, c0.id, (c) => c.masks.length >= 2 && !c.masks[0].stats.pending, 'recompute v2')
  console.log(`setup: patient ${code}, case ${c.id}, model ${model.name}, versions ${c.masks.map((m) => 'v' + m.version_no + ':' + m.source).join(' ')}`)
  return { pt, caseId: c.id, case: c }
}

// ---------- NIfTI (just enough to count voxels) ----------
function niiVoxels(buf) {
  let b = Buffer.from(buf)
  if (b[0] === 0x1f && b[1] === 0x8b) b = gunzipSync(b)
  const dims = [1, 2, 3].map((i) => b.readInt16LE(40 + 2 * i)), type = b.readInt16LE(70), off = Math.round(b.readFloatLE(108))
  const n = dims[0] * dims[1] * dims[2], set = new Set()
  const rd = { 2: (i) => b.readUInt8(off + i), 4: (i) => b.readInt16LE(off + 2 * i), 8: (i) => b.readInt32LE(off + 4 * i), 16: (i) => b.readFloatLE(off + 4 * i), 64: (i) => b.readDoubleLE(off + 8 * i), 512: (i) => b.readUInt16LE(off + 2 * i) }[type]
  if (!rd) throw new Error('nifti datatype ' + type)
  for (let i = 0; i < n; i++) if (rd(i) > 0) set.add(i)
  return { dims, set }
}
async function maskVoxels(doc, maskId) { return niiVoxels(await (await doc.get(`/masks/${maskId}/file`, true)).arrayBuffer()) }

// ---------- Browser over CDP ----------
async function browser() {
  const profile = join(HERE, '.profile', process.env.PROFILE ?? 'default'); mkdirSync(profile, { recursive: true })
  const port = Number(process.env.PORT ?? 9333)
  // A browser left on this port would be driven instead of ours, with its own profile and pages
  if (await fetch(`http://127.0.0.1:${port}/json/version`).then(() => true, () => false)) throw new Error(`port ${port} is taken by another browser: close it or set PORT`)
  const proc = spawn(process.env.BROWSER ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', [
    ...(process.env.HEADFUL ? ['--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--window-position=0,0'] : ['--headless=new']), `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check',
    ...(process.env.SOFT ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : []), '--ignore-gpu-blocklist', '--window-size=1600,1100', 'about:blank'], { stdio: 'ignore' })
  let target
  for (let i = 0; i < 200 && !target; i++) { await sleep(200); try { target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === 'page') } catch { /* not up yet */ } }
  if (!target) throw new Error('Edge did not start')
  const ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((r) => ws.addEventListener('open', r, { once: true }))
  let id = 0; const pending = new Map(), handlers = []
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data)
    if (m.id && pending.has(m.id)) { const [res, rej] = pending.get(m.id); pending.delete(m.id); m.error ? rej(new Error(m.error.message)) : res(m.result) }
    else if (m.method) for (const h of handlers) h(m.method, m.params)
  })
  const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, [res, rej]); ws.send(JSON.stringify({ id: i, method, params })) })
  const page = {
    send, on: (h) => handlers.push(h),
    dialogs: [], dialogAccept: false,
    async eval(expr) { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? 'eval error'); return r.result.value },
    async waitFor(expr, label, ms = 60000) { const t0 = Date.now(); for (;;) { try { const v = await page.eval(expr); if (v) return v } catch { /* page navigating */ } if (Date.now() - t0 > ms) throw new Error('timeout: ' + label); await sleep(300) } },
    async goto(url) { await send('Page.navigate', { url }); await sleep(800) },
    async click(x, y) {
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y })
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1, buttons: 1 })
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 })
    },
    /** Click the first visible element matching css whose text includes `text`. Returns false if missing or disabled. */
    async clickText(css, text) {
      const tab = /result-row|result-detail/.test(css) ? 'versions' : /lesion-list/.test(css) ? 'lesions' : null
      if (tab) { await page.eval(`document.getElementById('tab-${tab}')?.click()`); await sleep(150) }
      const box = await page.eval(`(() => { const el = [...document.querySelectorAll(${JSON.stringify(css)})].find((e) => e.textContent.includes(${JSON.stringify(text)}) && e.offsetParent); if (!el) return null; el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, disabled: !!el.disabled } })()`)
      if (!box || box.disabled) return false
      await page.click(box.x, box.y); await sleep(400); return true
    },
    async stroke(up = 0) {  // drag across the axial panel (bottom-left cell of the 4-panel layout)
      const r = await page.eval(`(() => { const c = document.querySelector('.vw canvas').getBoundingClientRect(); return { x: c.x, y: c.y, w: c.width, h: c.height } })()`)
      const x0 = r.x + r.w * 0.2, y0 = r.y + r.h * (0.75 - up)
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x0, y: y0 })
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: x0, y: y0, button: 'left', clickCount: 1, buttons: 1 })
      for (let k = 1; k <= 12; k++) await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x0 + k * 4, y: y0 + k, button: 'left', buttons: 1 })
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x0 + 48, y: y0 + 12, button: 'left', clickCount: 1 })
      await sleep(500)
    },
    liveMl: () => page.eval(`(() => { const m = document.querySelector('.edit-bar .live')?.textContent.match(/([\\d.,]+)\\s*mL/); return m ? Number(m[1].replace(',', '.')) : null })()`),
    editing: () => page.eval(`!!document.querySelector('.edit-bar')`),
    pid: proc.pid,
    close() { try { ws.close() } catch { /* closed */ } proc.kill() },
  }
  await send('Page.enable'); await send('Runtime.enable')
  await send('Network.enable'); await send('Network.clearBrowserCache'); await send('Network.disable')  // the profile outlives a build
  page.size = (width, height) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
  page.shot = async (name) => { mkdirSync(join(HERE, 'shots'), { recursive: true }); writeFileSync(join(HERE, 'shots', name + '.png'), Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64')) }
  page.errors = []
  page.on((m, p) => { if (m === 'Runtime.exceptionThrown') page.errors.push(p.exceptionDetails.exception?.description?.slice(0, 300) ?? 'exception'); if (m === 'Runtime.consoleAPICalled' && p.type === 'error') page.errors.push(p.args.map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 300)) })
  await page.size(1920, 950)
  page.on((method, p) => { if (method === 'Page.javascriptDialogOpening') { page.dialogs.push(p.type + ': ' + p.message); send('Page.handleJavaScriptDialog', { accept: page.dialogAccept }).catch(() => {}) } })
  return page
}

async function openCase(page, caseId) {
  await page.goto(WEB + '/login')
  await page.waitFor(`document.readyState === 'complete'`, 'login page')
  await page.eval(`Object.keys(localStorage).filter((k) => k.startsWith('workspace:')).forEach((k) => localStorage.removeItem(k))`)  // the profile outlives a run
  await page.eval(`fetch('/api/v1/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: ${JSON.stringify(USER)}, password: ${JSON.stringify(PW)} }) }).then((r) => r.status)`)
  await page.goto(`${WEB}/doctor/cases/${caseId}`)
  await page.waitFor(`!!document.querySelector('.vw canvas') && !document.querySelector('.vw-status')`, 'viewer loaded', 90000)
  await sleep(1500)
}
async function startEdit(page) {
  if (!await page.clickText('button', 'Sửa vùng khoanh')) throw new Error('edit button missing/disabled')
  await page.waitFor(`/mL/.test(document.querySelector('.edit-bar .live')?.textContent ?? '')`, 'drawing loaded')
}
const shownVersion = (page) => page.eval(`document.querySelector('.result.shown strong')?.textContent ?? ''`)

// ---------- Scenarios ----------


async function portal(doc) {
  const { pt, caseId, case: c } = await setup(doc)
  const [v2, v1] = c.masks
  const acc = await doc.post(`/patients/${pt.id}/account`)
  let pat = await login(acc.username, acc.temporary_password)
  const newPw = 'Zz-' + Math.random().toString(36).slice(2) + '-9Q'
  const ch = await fetch(`${B}/auth/change-password`, { method: 'POST', headers: { Authorization: `Bearer ${pat.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ current_password: acc.temporary_password, new_password: newPw }) })
  if (ch.ok) pat = { token: (await ch.json()).access_token }
  const P = client(pat.token)
  check('P1 not approved: result list empty', (await P.get('/me/results')).length === 0)
  check('P1 not approved: result 404', (await P.status('GET', `/me/results/${caseId}`)) === 404)
  check('P1 not approved: mask 404', (await P.status('GET', `/me/results/${caseId}/mask`)) === 404)
  check('P1 not approved: dwi 404', (await P.status('GET', `/me/results/${caseId}/dwi`)) === 404)
  for (const [path, label] of [[`/cases/${caseId}`, 'case'], [`/masks/${v1.id}/file`, 'mask file v1'], [`/masks/${v2.id}/file`, 'mask file v2'], [`/cases/${caseId}/volumes/dwi/file`, 'dwi file'], [`/patients/${pt.id}`, 'patient record']])
    check(`P2 doctor API blocked for patient: ${label}`, (await P.status('GET', path)) === 403)
  await doc.post(`/cases/${caseId}/approve`, { mask_version_id: v1.id, patient_note: 'B-safety portal test' })
  const r = await P.get(`/me/results/${caseId}`)
  check('P3 approved: result visible with the approved version stats', r.stats.volume_ml === v1.stats.volume_ml && r.edited_by_doctor === false, JSON.stringify(r.stats).slice(0, 80))
  const got = niiVoxels(await (await P.get(`/me/results/${caseId}/mask`, true)).arrayBuffer()).set
  const want1 = (await maskVoxels(doc, v1.id)).set, not2 = (await maskVoxels(doc, v2.id)).set
  check('P3 portal mask = approved v1, not the newer v2', got.size === want1.size && [...want1].every((i) => got.has(i)) && !(got.size === not2.size && [...not2].every((i) => got.has(i))), `${got.size} vs v1 ${want1.size}, v2 ${not2.size}`)
  check('P3 still no access to other versions via doctor API', (await P.status('GET', `/masks/${v2.id}/file`)) === 403)
  await doc.post(`/cases/${caseId}/unapprove`)
  check('P4 withdrawn: result 404 again', (await P.status('GET', `/me/results/${caseId}`)) === 404)
  check('P4 withdrawn: mask 404 again', (await P.status('GET', `/me/results/${caseId}/mask`)) === 404)
}

/** Crosshair position from the line under the viewer ("Vị trí (mm) 17,5, 9,5, -0,5 · …"), vi-VN decimals. */
const probeMm = async (page) => { await page.waitFor(`!!document.querySelector('.vw-loc')?.textContent`, 'position line', 10000).catch(() => {}); return page.eval(`(() => { const t = document.querySelector('.vw-loc')?.textContent ?? ''; const m = t.match(/\\(mm\\)\\s*([^·]+)/); return m ? m[1].trim().split('; ').map((v) => Number(v.replace('−', '-').replace(/\\./g, '').replace(',', '.'))) : null })()`) }
const near = (a, b, tol = 1.01) => !!a && a.length === 3 && a.every((v, i) => Math.abs(v - b[i]) <= tol)

const CODE = { '?': 'Slash', '/': 'Slash', '+': 'Equal', '=': 'Equal', '-': 'Minus', ' ': 'Space' }
/** A key as a real keyboard sends it (with `code`, which NiiVue's own shortcuts read) to whatever has the focus. */
const rawKey = async (page, key, modifiers = 0) => {
  const code = CODE[key] ?? (/^[a-z]$/i.test(key) ? 'Key' + key.toUpperCase() : /^\d$/.test(key) ? 'Digit' + key : key), mod = modifiers | (key === '?' || key === '+' ? 8 : 0)
  const vk = code === 'Slash' ? 191 : code.startsWith('Key') ? code.charCodeAt(3) : { ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Escape: 27 }[key] ?? 0
  await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: vk, text: key.length === 1 && !(mod & 3) ? key : undefined, modifiers: mod }); await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk, modifiers: mod }); await sleep(400)
}
const press = async (page, key, modifiers = 0) => { await page.eval(`document.querySelector('.vw').focus()`); await rawKey(page, key, modifiers) }
const dragOn = async (page, x, y, dx, dy, { modifiers = 0, button = 'left', buttons = 1, steps = 10 } = {}) => {
  await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, modifiers })
  await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button, clickCount: 1, buttons, modifiers })
  for (let k = 1; k <= steps; k++) await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x + (dx * k) / steps, y: y + (dy * k) / steps, button, buttons, modifiers })
  await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x + dx, y: y + dy, button, clickCount: 1, modifiers })
  await sleep(500)
}
const wheelAt = async (page, x, y, deltaY) => { await page.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY }); await sleep(500) }
const setSelect = async (page, css, v) => { await page.eval(`(() => { const s = document.querySelector(${JSON.stringify(css)}); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, ${JSON.stringify(v)}); s.dispatchEvent(new Event('change', { bubbles: true })) })()`); await sleep(1200) }
const setLayout = async (page, v) => { await setSelect(page, '.grid-select', v); await page.waitFor(`!document.querySelector('.vw-status')`, 'layout ' + v, 60000); await sleep(500) }
const paneRects = (page) => page.eval(`[...document.querySelectorAll('.vw-host canvas')].filter((c) => c.clientWidth).map((c) => { const r = c.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height } })`)
/** Per pane, from a screenshot: crosshair column/row (px in the pane), red (mask) and grey (brain) pixel counts, brain box. */
async function look(page) {
  const png = (await page.send('Page.captureScreenshot', { format: 'png' })).data
  return page.eval(`(async () => {
    const im = new Image(); im.src = 'data:image/png;base64,${png}'; await im.decode()
    const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0)
    return [...document.querySelectorAll('.vw-host canvas')].filter((e) => e.clientWidth).map((e) => {
      const r = e.getBoundingClientRect(), w = Math.round(r.width), h = Math.round(r.height), d = g.getImageData(Math.round(r.x), Math.round(r.y), w, h).data
      const col = new Array(w).fill(0), row = new Array(h).fill(0), gc = new Array(w).fill(0), gr = new Array(h).fill(0); let red = 0
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4, R = d[i], G = d[i + 1], B = d[i + 2]
        if (R > 150 && G > 100 && B < 0.62 * R && R - B > 80 && G - B > 30) { col[x]++; row[y]++ }
        else if (R - G > 45 && R - B > 45) red++
        else if (R > 60 && Math.abs(R - G) < 22 && Math.abs(G - B) < 22 && (y > 45 || (x > 200 && x < w - 40))) { gc[x]++; gr[y]++ } }
      const top = (a) => { const m = Math.max(...a); const idx = a.map((v, i) => [v, i]).filter(([v]) => v > 0.6 * m).map(([, i]) => i); return m < 60 ? null : idx.reduce((p, q) => p + q, 0) / idx.length }
      const span = (a) => [a.findIndex((n) => n >= 15), a.length - 1 - [...a].reverse().findIndex((n) => n >= 15)]
      return { cx: top(col), cy: top(row), red, box: [...span(gc), ...span(gr)], w, h }
    })
  })()`)
}
const sameCross = (v, tol = 1.5) => v.length === 2 && v.every((p) => p.cx !== null && p.cy !== null) && Math.abs(v[0].cx - v[1].cx) <= tol && Math.abs(v[0].cy - v[1].cy) <= tol
const cs = (v) => v.map((p) => `(${p.cx?.toFixed(1)}, ${p.cy?.toFixed(1)}) red ${p.red} box ${p.box}`).join(' | ')
const wlPanes = (page) => page.eval(`[...document.querySelectorAll('.wl-readout')].map((e) => e.textContent)`)
/** Where the first pane looks, by clicking two points: centre (mm) and px per mm. Moves the crosshair. */
async function viewBox(page) {
  const [r] = await paneRects(page), d = 100, at = async (dx, dy) => { await page.click(r.x + r.w / 2 + dx, r.y + r.h / 2 + dy); await sleep(400); return probeMm(page) }
  const a = await at(-d, -d), b = await at(d, d)
  return { c: a.map((v, i) => (v + b[i]) / 2), k: (2 * d) / Math.abs(a[0] - b[0]), r }
}

/** Workspace presets, resize, Custom, fallback: nothing here may touch the reading state, a version or a drawing. */
async function workspaceSuite(doc) {
  const { caseId, case: zz } = await setup(doc)
  const page = await browser()
  const stored = () => page.eval(`(() => { const k = Object.keys(localStorage).filter((k) => k.startsWith('workspace:') && k !== 'workspace:other'); return k.length === 1 ? { key: k[0], ...JSON.parse(localStorage.getItem(k[0])) } : null })()`)
  const ui = () => page.eval(`(() => { const p = (s) => { const e = document.querySelector('.panel.' + s); return e.hidden ? null : { mode: e.classList.contains('overlay') ? 'overlay' : 'push', w: Math.round(e.getBoundingClientRect().width), note: !!e.querySelector('.panel-fallback') } }; return { l: p('l'), r: p('r'), name: document.querySelector('[popovertarget=ws-menu]').textContent, stage: Math.round(document.querySelector('.vw').getBoundingClientRect().width) } })()`)
  const menu = async (text) => { await page.clickText('.study-head button', 'Workspace'); const ok = await page.clickText('.ws-menu button', text); await sleep(500); return ok }
  const tag = () => page.eval(`document.querySelectorAll('.vw canvas').forEach((c, i) => { c.__tag = i + 1 })`)
  const tagged = () => page.eval(`[...document.querySelectorAll('.vw canvas')].map((c) => c.__tag ?? 0).join()`)
  const read = async () => ({ p: await probeMm(page), wl: String(await wlPanes(page)), v: await shownVersion(page), slice: await page.eval(`[...document.querySelectorAll('.viewer-tools .seg > span')].map((e) => e.textContent).join()`), layout: await page.eval(`document.querySelector('.grid-select').value`) })
  const J = JSON.stringify
  try {
    const pt = (await doc.get('/patients?q=ISLES0002')).find((p) => p.code === 'ISLES0002'), real = (await doc.get(`/patients/${pt.id}/cases`))[0].id
    await openCase(page, real); await page.waitFor(`document.querySelector('.vw-loc')?.textContent`, 'position line', 90000)
    let u = await ui()
    check('W1 first visit is Reading: left closed, right push 340', !u.l && u.r.mode === 'push' && u.r.w === 340 && /Reading/.test(u.name) && !/•/.test(u.name), J(u))
    const [c0] = await paneRects(page)
    await page.click(c0.x + c0.w * 0.42, c0.y + c0.h * 0.4); await sleep(400)
    await dragOn(page, c0.x + c0.w * 0.5, c0.y + c0.h * 0.5, 30, 15, { button: 'right', buttons: 2 }); await tag()
    const r0 = await read(), tags = await tagged()
    for (const [name, l, r] of [['Focus', null, null], ['Processing', 'push', 'push'], ['Reading', null, 'push']]) {
      await menu(name); u = await ui(); const r1 = await read()
      check(`W2 ${name}: the right panels`, (u.l?.mode ?? null) === l && (u.r?.mode ?? null) === r && u.name.includes(name), J(u))
      check(`W2 ${name}: crosshair, slice, W/L, version, layout kept`, near(r1.p, r0.p, 0.01) && r1.wl === r0.wl && r1.v === r0.v && r1.slice === r0.slice && r1.layout === r0.layout, `${J(r0)} ${J(r1)}`)
      const v = await look(page); check(`W2 ${name}: both panes together, brain not cropped`, sameCross(v) && v.every((p) => p.box[0] > 1 && p.box[1] < p.w - 2), cs(v))
      await page.shot('ws-1920-' + name)
    }
    check('W2 canvases never rebuilt', (await tagged()) === tags, await tagged())
    // Hand-made zoom survives a round trip
    await press(page, '+'); await press(page, '+'); const z0 = await viewBox(page); await menu('Focus'); await menu('Reading'); const z1 = await viewBox(page)
    check('W3 manual zoom and centre survive Focus and back', near(z0.c, z1.c, 0.6) && Math.abs(z0.k - z1.k) / z0.k < 0.02, `${J(z0)} ${J(z1)}`)
    await page.clickText('.viewer-tools button', 'Đặt lại'); await sleep(500)
    // Resize
    const edge = (s) => page.eval(`(() => { const r = document.querySelector('.panel.${s} .panel-edge').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })()`)
    const p0 = await probeMm(page); let e = await edge('r')
    await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: e.x, y: e.y }); await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: e.x, y: e.y, button: 'left', clickCount: 1, buttons: 1 })
    for (let k = 1; k <= 10; k++) await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: e.x - 10 * k, y: e.y, button: 'left', buttons: 1 })
    await sleep(400); u = await ui(); const mid = await stored()
    check('W4 the width follows the mouse, nothing saved yet', Math.abs(u.r.w - 440) <= 4 && mid.current.r.w === 340, `${J(u)} saved ${mid.current.r.w}`)
    await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: e.x - 100, y: e.y, button: 'left', clickCount: 1 }); await sleep(400); u = await ui()
    check('W4 saved on release, marked as changed', (await stored()).current.r.w === u.r.w && /Reading •/.test(u.name), J(u))
    check('W4 the crosshair did not move', near(await probeMm(page), p0, 0.01))
    let v = await look(page); check('W4 both panes still together', sameCross(v), cs(v))
    e = await edge('r'); await dragOn(page, e.x, e.y, -900, 0); check('W4 maximum width', (await ui()).r.w === 560, J(await ui()))
    e = await edge('r'); await dragOn(page, e.x, e.y, 500, 0); check('W4 minimum width', (await ui()).r.w === 300, J(await ui()))
    await page.eval(`document.querySelector('.panel.r .panel-edge').focus()`); for (const t of ['keyDown', 'keyUp']) await page.send('Input.dispatchKeyEvent', { type: t, key: 'ArrowLeft' })
    await sleep(400); check('W4 arrow key on the edge', (await ui()).r.w === 316 && near(await probeMm(page), p0, 0.01), J(await ui()))
    // Custom
    await page.clickText('.study-head button', 'Dữ liệu'); await page.eval(`document.querySelector('.panel.l .seg button').click()`); await sleep(300)
    e = await edge('l'); await dragOn(page, e.x, e.y, 60, 0); const mine = await ui(); await page.shot('ws-custom')
    check('W5 no Custom before saving', (await stored()).custom === null && mine.l.mode === 'push' && Math.abs(mine.l.w - 350) <= 4, J(mine))
    await menu('Lưu thành Custom'); u = await ui(); check('W5 saved as Custom', /Custom/.test(u.name) && !/•/.test(u.name), u.name)
    const cust = J((await stored()).custom)
    await menu('Focus'); check('W5 a preset keeps Custom', J((await stored()).custom) === cust)
    await menu('Custom'); u = await ui(); check('W5 Custom comes back', u.l.w === mine.l.w && u.r.w === mine.r.w, J(u))
    await page.clickText('.study-head button', 'Kết quả'); check('W5 closing a panel marks Custom changed, Custom itself untouched', /Custom •/.test((await ui()).name) && J((await stored()).custom) === cust)
    await menu('Đặt lại'); u = await ui(); check('W5 reset = original Reading, Custom kept', !u.l && u.r.w === 340 && J((await stored()).custom) === cust, J(u))
    await menu('Custom')
    const s0 = await stored(); await page.eval(`localStorage.setItem('workspace:other', JSON.stringify({ preset: 'focus', current: { l: { open: false, mode: 'push', w: 300 }, r: { open: false, mode: 'push', w: 300 } }, custom: null }))`)
    await page.goto(`${WEB}/doctor/cases/${real}`); await page.waitFor(`document.querySelector('.vw-loc')?.textContent`, 'reloaded', 90000); u = await ui()
    check('W6 reload restores the workspace; another account\'s key is ignored', u.l?.w === mine.l.w && /Custom/.test(u.name) && /^workspace:[0-9a-f-]{36}$/.test(s0.key), `${s0.key.length} ${J(u)}`)
    page.dialogAccept = true; await menu('Xóa Custom'); u = await ui(); check('W6 delete Custom: gone, panels stay, back to Reading •', (await stored()).custom === null && u.l?.w === mine.l.w && /Reading •/.test(u.name), J(u)); page.dialogAccept = false
    await page.eval(`localStorage.setItem('${s0.key}', '{"preset":"custom","current":{"l":{"open":"x"}}}')`); await page.goto(`${WEB}/doctor/cases/${real}`); await page.waitFor(`document.querySelector('.vw-loc')?.textContent`, 'reloaded', 90000); u = await ui()
    check('W6 broken saved data falls back to Reading', !u.l && u.r.w === 340, J(u))
    // Narrow windows: fallback is temporary and never saved; no page scroll
    await menu('Processing'); const wide = J((await stored()).current)
    for (const [w, h] of [[1920, 950], [1440, 780], [1366, 648]]) {
      await page.size(w, h); await sleep(900)
      for (const name of ['Reading', 'Focus', 'Processing']) {
        await menu(name); u = await ui(); v = await look(page)
        const sc = await page.eval(`[document.documentElement.scrollHeight <= innerHeight, document.documentElement.scrollWidth <= innerWidth, document.querySelector('.study').getBoundingClientRect().height === innerHeight]`)
        check(`W7 ${w}x${h} ${name}: no page scroll, stage >= 800`, sc.every(Boolean) && u.stage >= 800, `${J(sc)} ${J(u)} brain ${v.map((p) => p.box[3] - p.box[2])}`)
        await page.shot(`ws-${w}-${name}`)
      }
    }
    check('W7 at 1366 the left panel falls back to overlay and says so', u.l.mode === 'overlay' && u.l.note && u.r.mode === 'push', J(u))
    check('W7 the fallback is not saved', J((await stored()).current) === wide)
    await page.size(1920, 950); await sleep(800); check('W7 wide again: push again', (await ui()).l.mode === 'push')
    // Overlay on top of the picture does not leak events
    await menu('Reading'); await page.clickText('.study-head button', 'Dữ liệu'); await sleep(300); const q0 = await read()
    await wheelAt(page, 150, 700, 240); await page.click(150, 760); await sleep(300); await dragOn(page, 100, 720, 80, 20, { button: 'right', buttons: 2 })
    let q1 = await read(); check('W8 wheel, click and right-drag on an overlay do not reach the viewer', J(q0) === J(q1), `${J(q0)} ${J(q1)}`)
    await page.clickText('.study-head button', 'Workspace'); const [c1] = await paneRects(page); await page.click(c1.x + c1.w * 0.7, c1.y + c1.h * 0.7); await sleep(500); q1 = await read()
    check('W8 a click that closes the menu does not move the crosshair', near(q0.p, q1.p, 0.001) && !(await page.eval(`document.querySelector('.ws-menu').matches(':popover-open')`)), J(q1))
    // Version and comparison
    await openTab(page, 'Phiên bản'); await setSelect(page, '.result-detail select', await page.eval(`document.querySelector('.result-detail select').options[1].value`)); await sleep(1500)
    const sel = () => page.eval(`document.querySelector('.result-detail select').value`), k0 = await sel(), leg0 = await page.eval(`document.querySelector('.compare-legend').textContent`)
    for (const name of ['Focus', 'Processing', 'Reading']) await menu(name)
    check('W9 comparison and version survive three presets', (await sel()) === k0 && (await page.eval(`document.querySelector('.compare-legend')?.textContent`)) === leg0 && (await shownVersion(page)) === r0.v, leg0)

    // Unsaved drawing: the same stroke, saved at once and saved after every workspace change, must give the same voxels
    const drawAndSave = async (between) => {
      await openCase(page, caseId); await page.waitFor(`document.querySelector('.vw-loc')?.textContent`, 'zz', 60000)
      await page.clickText('button.result-row', 'v2'); await sleep(1500)
      const n = (await doc.get(`/cases/${caseId}`)).masks.length
      await startEdit(page); await page.stroke(); const ml = await page.liveMl(); await tag()
      if (between) await between(ml)
      await page.clickText('.edit-bar button', 'Lưu thành phiên bản mới')
      const c = await waitCase(doc, caseId, (x) => x.masks.length > n && !x.masks[0].stats.pending, 'saved')
      return (await maskVoxels(doc, c.masks[0].id)).set
    }
    const A = await drawAndSave()
    const Bv = await drawAndSave(async (ml) => {
      const t = await tagged()
      for (const name of ['Focus', 'Processing', 'Reading']) { await menu(name); check(`W10 ${name} while drawing: still editing, same volume`, await page.editing() && (await page.liveMl()) === ml && await page.eval(`!!document.querySelector('.edit-bar .dirty')`), `${ml} ${await page.liveMl()}`) }
      const ed = await edge('r'); await dragOn(page, ed.x, ed.y, -80, 0); await page.size(1366, 648); await sleep(800); await page.size(1920, 950); await sleep(800)
      await page.clickText('.study-head button', 'Workspace'); const [cc] = await paneRects(page); await page.click(cc.x + cc.w * 0.8, cc.y + cc.h * 0.2); await sleep(500)
      check('W10 resize, small window, closing the menu over the picture: nothing drawn', (await page.liveMl()) === ml, `${ml} ${await page.liveMl()}`)
      check('W10 same canvases', (await tagged()) === t)
    })
    check('W10 saved voxels identical with and without workspace changes', A.size === Bv.size && [...A].every((i) => Bv.has(i)), `${A.size} ${Bv.size}, v2 ${zz.masks[0].stats.lesion_count}`)
    // Left overlay steps aside once when an edit starts, and comes back; not saved
    await menu('Reading'); await page.clickText('.study-head button', 'Dữ liệu'); await sleep(300); const sv = J(await stored())
    await startEdit(page); check('W11 edit start closes the left overlay', !(await ui()).l); await page.clickText('.edit-bar button', 'Hủy'); await sleep(600)
    check('W11 it returns after the edit, nothing saved', !!(await ui()).l && J(await stored()) === sv)
    check('no console errors', page.errors.length === 0, page.errors.slice(0, 3).join(' || '))
  } catch (e) { await page.shot('ws-fail'); throw e } finally { page.close() }
}

async function dualSuite(doc) {
  const page = await browser(), warn = []
  page.on((m, p) => { if (m === 'Runtime.consoleAPICalled' && ['warning', 'error'].includes(p.type)) { const t = p.args.map((a) => a.value ?? a.description ?? '').join(' '); if (/WebGL|context|too many/i.test(t)) warn.push(t.slice(0, 200)) } })
  try {
    const pt = (await doc.get('/patients?q=ISLES0002')).find((p) => p.code === 'ISLES0002')
    await openCase(page, (await doc.get(`/patients/${pt.id}/cases`))[0].id)
    await page.waitFor(`document.querySelector('.vw-loc')?.textContent`, 'position line', 90000)
    await setLayout(page, 'mpr')
    const mm0 = await probeMm(page)
    await setLayout(page, 'dual')
    let v = await look(page), R = await paneRects(page)
    check('D1 two canvases of the same size', R.length === 2 && R[0].w === R[1].w && R[0].h === R[1].h, JSON.stringify(R))
    check('D1 MPR -> dual keeps the position', near(await probeMm(page), mm0, 0.01), JSON.stringify(await probeMm(page)))
    check('D1 crosshair on the same spot in both', sameCross(v), cs(v))
    check('D1 mask in both, about the same area', v[0].red > 50 && Math.abs(v[0].red - v[1].red) < 0.25 * v[0].red, cs(v))
    check('D1 brain not cropped', v.every((p) => p.box[0] > 2 && p.box[2] > 2 && p.box[1] < p.w - 3 && p.box[3] < p.h - 3), cs(v))
    await page.shot('dual-1920')
    const idle = await page.eval(`(async () => { let n = 0; const P = WebGL2RenderingContext.prototype, keep = {}; for (const k of ['drawArrays', 'drawElements', 'clear']) { keep[k] = P[k]; P[k] = function (...a) { n++; return keep[k].apply(this, a) } } await new Promise((r) => setTimeout(r, 2000)); Object.assign(P, keep); return n })()`)
    check('D1 no redraw loop while idle', idle === 0, idle + ' GL draws in 2 s')
    const [a, b] = R, P = [0.4, 0.35]
    await page.click(a.x + a.w * P[0], a.y + a.h * P[1]); await sleep(500); const m1 = await probeMm(page); v = await look(page)
    check('D2 click on DWI moves ADC', sameCross(v) && Math.abs(v[0].cx - a.w * P[0]) < 4, cs(v))
    await page.click(b.x + b.w * 0.6, b.y + b.h * 0.6); await sleep(500); const m2 = await probeMm(page); v = await look(page)
    check('D2 click on ADC moves DWI and the status line', sameCross(v) && Math.abs(v[0].cx - a.w * 0.6) < 4 && !near(m1, m2, 1), `${JSON.stringify(m1)} -> ${JSON.stringify(m2)} ${cs(v)}`)
    await page.click(b.x + b.w * P[0], b.y + b.h * P[1]); await sleep(500)
    check('D2 same point on ADC = same mm as on DWI', near(await probeMm(page), m1, 0.05), `${JSON.stringify(await probeMm(page))} vs ${JSON.stringify(m1)}`)
    await wheelAt(page, b.x + b.w / 2, b.y + b.h / 2, 120); const m3 = await probeMm(page)
    check('D2 wheel on ADC changes the slice for both', Math.abs(m3[2] - m1[2]) > 0.5 && Math.abs(m3[2] - m1[2]) < 6, `${JSON.stringify(m1)} -> ${JSON.stringify(m3)}`)
    for (const k of ['ArrowUp', 'n', 'n']) await press(page, k)
    v = await look(page); check('D2 keyboard (arrow, N) keeps both together', sameCross(v), cs(v))
    const wl0 = await wlPanes(page)
    await dragOn(page, b.x + b.w * 0.5, b.y + b.h * 0.5, 40, 20, { button: 'right', buttons: 2 }); const wl1 = await wlPanes(page)
    check('D3 W/L on ADC leaves DWI alone', wl1[0] === wl0[0] && wl1[1] !== wl0[1], `${wl0} -> ${wl1}`)
    await dragOn(page, a.x + a.w * 0.5, a.y + a.h * 0.5, 30, -20, { button: 'right', buttons: 2 }); const wl2 = await wlPanes(page)
    check('D3 W/L on DWI leaves ADC alone', wl2[0] !== wl1[0] && wl2[1] === wl1[1], `${wl1} -> ${wl2}`)
    v = await look(page); await dragOn(page, b.x + b.w * 0.5, b.y + b.h * 0.5, 60, 30, { modifiers: 8 }); let v2 = await look(page)
    check('D4 pan on ADC moves both the same', Math.abs((v2[0].box[0] - v[0].box[0]) - (v2[1].box[0] - v[1].box[0])) <= 12 && Math.abs(v2[0].box[0] - v[0].box[0]) > 20, `${cs(v)} -> ${cs(v2)}`)
    await press(page, '+'); v2 = await look(page); check('D4 zoom keeps both together', sameCross(v2, 2.5) || v2[0].cx === null, cs(v2))
    const s0 = { p: await probeMm(page), wl: await wlPanes(page), v: await shownVersion(page) }
    await setLayout(page, 'mpr'); await page.clickText('.viewer-tools .seg button', 'ADC'); await sleep(1500)
    check('D5 ADC keeps its W/L in MPR', (await wlPanes(page))[0] === s0.wl[1], `${await wlPanes(page)} vs ${s0.wl}`)
    await setLayout(page, 'quad'); await setLayout(page, 'dual')
    const s1 = { p: await probeMm(page), wl: await wlPanes(page), v: await shownVersion(page) }
    check('D5 dual -> MPR -> 4 panels -> dual keeps crosshair, W/L, version', near(s1.p, s0.p, 0.01) && String(s1.wl) === String(s0.wl) && s1.v === s0.v, `${JSON.stringify(s0)} vs ${JSON.stringify(s1)}`)
    await page.clickText('.viewer-tools button', 'Đặt lại'); await sleep(600)
    check('D6 Reset: both W/L back to auto, crosshair kept', String(await wlPanes(page)) === String(wl0) && near(await probeMm(page), s0.p, 0.01), `${await wlPanes(page)} vs ${wl0}`)
    await press(page, 'n'); v = await look(page)
    await page.clickText('.viewer-tools button', 'L⇄R'); await sleep(600); v2 = await look(page)
    check('D7 L⇄R mirrors both', sameCross(v2) && Math.abs(v2[0].cx + v[0].cx - v[0].w) < 12, `${cs(v)} -> ${cs(v2)}`)
    await page.clickText('.viewer-tools button', 'L⇄R'); await sleep(400)
    // D8 must fail if the button is missing or does nothing: move the crosshair off the mask first, then expect it back on it.
    const onMask = () => page.eval(`/: (có|yes)$/.test(document.querySelector('.vw-loc')?.textContent?.trim() ?? '')`)
    const [d8] = await paneRects(page); await page.click(d8.x + d8.w * 0.25, d8.y + d8.h * 0.25); await sleep(600); const off = !(await onMask())
    const went = await page.clickText('.lesion-list button', 'Định vị'); await sleep(600); v = await look(page)
    check('D8 lesion list moves both onto the lesion', went && off && await onMask() && sameCross(v), `button ${went}, off the mask before ${off}, ${cs(v)}`)
    await press(page, 'm'); v2 = await look(page); check('D8 M hides the mask in both', v2.every((p, i) => p.red < 0.35 * v[i].red), `${cs(v)} -> ${cs(v2)}`); await press(page, 'm')
    // FLAIR is one click away and comes back
    const f0 = await probeMm(page)
    await page.clickText('.viewer-tools button', 'FLAIR'); await sleep(2500); await page.waitFor(`!document.querySelector('.vw-status')`, 'flair', 60000); await sleep(800)
    check('D9 FLAIR button opens FLAIR in MPR at the same point', /FLAIR/.test(await page.eval(`document.querySelector('.vw-cap').textContent`)) && near(await probeMm(page), f0, 0.2), JSON.stringify(await probeMm(page)))
    await setLayout(page, 'dual'); v = await look(page)
    check('D9 back to dual: same point, both together', near(await probeMm(page), f0, 0.2) && sameCross(v), `${JSON.stringify(f0)} ${JSON.stringify(await probeMm(page))} ${cs(v)}`)
    // Maximise DWI and back
    await page.eval(`document.querySelector('.btn-max').click()`); await sleep(900); const one = await paneRects(page)
    check('D10 maximise shows one canvas across the stage', one.length === 1 && one[0].w > 1.9 * a.w, JSON.stringify(one))
    await press(page, 'Escape'); v = await look(page); check('D10 Esc restores both', sameCross(v), cs(v))
    // PDF picture has both sides
    await page.eval(`window.__s = undefined; window.print = () => { const im = document.querySelector('.print-report img'); window.__s = { w: im.naturalWidth, h: im.naturalHeight, src: im.src } }`)
    await page.clickText('.study button', 'Xuất'); await page.waitFor('!!window.__s', 'report', 15000)
    const pic = await page.eval('window.__s'); writeFileSync(join(HERE, 'shots', 'dual-pdf.png'), Buffer.from(pic.src.split(',')[1], 'base64'))
    check('D11 PDF picture holds both sides', Math.abs(pic.w - (2 * a.w + 6)) < 4, `${pic.w} x ${pic.h}`)
    // Compare two versions
    await openTab(page, 'Phiên bản'); await setSelect(page, '.result-detail select', await page.eval(`document.querySelector('.result-detail select').options[1].value`)); await sleep(2000)
    check('D12 comparison works in dual', await page.eval(`!!document.querySelector('.compare-legend')`)); await page.shot('dual-compare')
    await setSelect(page, '.result-detail select', ''); await sleep(1500); v = await look(page)
    check('D12 ending it restores the red mask in both', v.every((p) => p.red > 50) && !(await page.eval(`!!document.querySelector('.compare-legend')`)), cs(v))
    // Resize: auto-fit and hand-made views
    const A = await viewBox(page); await page.size(1366, 648); await sleep(1200); const B1 = await viewBox(page); v = await look(page)
    check('D13 auto-fit after shrinking: whole brain, same centre', near(A.c, B1.c, 1.5) && v.every((p) => p.box[0] > 1 && p.box[2] > 1 && p.box[1] < p.w - 2 && p.box[3] < p.h - 2), `${JSON.stringify(A.c)} ${JSON.stringify(B1.c)} ${cs(v)}`)
    await page.shot('dual-1366'); await page.size(1920, 950); await sleep(1200); const A2 = await viewBox(page)
    check('D13 auto-fit back to the first size', Math.abs(A2.k - A.k) < 0.02 * A.k && near(A2.c, A.c, 0.5), `${A.k} ${A2.k}`)
    for (const k of ['+', '+', '+']) await press(page, k)
    await dragOn(page, A.r.x + A.r.w / 2, A.r.y + A.r.h / 2, 70, 40, { modifiers: 8 })
    const M0 = await viewBox(page); await page.size(1366, 648); await sleep(1200); const M1 = await viewBox(page)
    const s = Math.min(M1.r.w, M1.r.h) / Math.min(M0.r.w, M0.r.h), fov0 = Math.min(M0.r.w, M0.r.h) / M0.k, fov1 = Math.min(M1.r.w, M1.r.h) / M1.k
    check('D14 hand-made view: centre within 1 voxel (2 mm)', near(M0.c, M1.c, 2), `${JSON.stringify(M0.c)} ${JSON.stringify(M1.c)}`)
    check('D14 hand-made view: px/mm scales with the pane, field of view within 2 %', Math.abs(M1.k / M0.k - s) < 0.03 * s && Math.abs(fov1 - fov0) < 0.03 * fov0, `k ${M0.k.toFixed(2)} -> ${M1.k.toFixed(2)}, pane x${s.toFixed(3)}, fov ${fov0.toFixed(1)} -> ${fov1.toFixed(1)} mm`)
    await page.size(1920, 950); await sleep(1200); const M2 = await viewBox(page)
    check('D14 and returns to the same view', near(M0.c, M2.c, 0.5) && Math.abs(M2.k - M0.k) < 0.01 * M0.k, `${M0.k} ${M2.k}`)
    for (let i = 0; i < 10; i++) { await setLayout(page, 'mpr'); await setLayout(page, 'dual') }
    v = await look(page); check('D15 10 layout round trips: two canvases, still together', v.length === 2 && await page.eval(`document.querySelectorAll('.vw-host canvas').length`) === 2, cs(v))
    check('D15 no WebGL warnings, no script errors', warn.length === 0 && page.errors.length === 0, [...warn, ...page.errors].slice(0, 3).join(' || '))
  } finally { page.close() }
  // Editing
  const { caseId } = await setup(doc), p = await browser()
  try {
    p.dialogAccept = true
    await openCase(p, caseId); await setLayout(p, 'dual'); await startEdit(p); await sleep(800)
    const e0 = await look(p); await p.stroke(); const e1 = await look(p)
    check('D16 a stroke on DWI shows on ADC', e1[0].red > e0[0].red + 100 && Math.abs((e1[1].red - e0[1].red) - (e1[0].red - e0[0].red)) < 0.3 * (e1[0].red - e0[0].red), `${cs(e0)} -> ${cs(e1)}`)
    check('D16 sides are labelled', await p.eval(`[...document.querySelectorAll('.vw-cap')].map((e) => e.textContent).join()`).then((t) => /đang sửa/.test(t) && /đối chiếu/.test(t)))
    await p.shot('dual-edit')
    const ml = await p.liveMl(), [, adc] = await paneRects(p); await dragOn(p, adc.x + adc.w * 0.3, adc.y + adc.h * 0.7, 40, 10)
    check('D16 dragging on ADC never draws', (await p.liveMl()) === ml, `${ml} ${await p.liveMl()}`)
    const before = await p.liveMl(); await setLayout(p, 'mpr'); await setLayout(p, 'dual'); const e2 = await look(p)
    check('D17 layout trip keeps the unsaved stroke, also on ADC', (await p.liveMl()) === before && e2[1].red > 100, `${before} ${await p.liveMl()} ${cs(e2)}`)
    await p.clickText('.edit-bar button', 'Hoàn tác'); await sleep(600); const e3 = await look(p)
    check('D17 undo clears it on both', Math.abs(e3[0].red - e3[1].red) < 0.35 * e3[0].red + 60 && e3[0].red < e1[0].red, cs(e3))
    await p.clickText('.edit-bar button', 'Hủy'); await sleep(800); const e4 = await look(p)
    check('D17 after cancel both show the saved mask again', Math.abs(e4[0].red - e4[1].red) < 0.35 * e4[0].red + 60, cs(e4))
    check('D17 no script errors', p.errors.length === 0, p.errors.slice(0, 3).join(' || '))
  } finally { p.close() }
}
async function smokeSuite(doc) {
  const { caseId, case: c0 } = await setup(doc), page = await browser(), J = JSON.stringify
  const path = () => page.eval(`document.querySelector('.brush path')?.getAttribute('d') ?? ''`), at = (x, y) => page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y })
  const tool = (n) => page.eval(`[...document.querySelectorAll('.edit-bar .seg button')].find((b) => b.textContent === ${J(n)}).click()`)
  try {
    await openCase(page, caseId); const prod = await page.eval(`!window.__nv && !document.querySelector('script[src*="@vite"]')`); check('S0 this is the production build', prod)
    await startEdit(page); await page.eval(`document.activeElement.blur()`); await tool('Vuông'); for (let i = 0; i < 12; i++) await rawKey(page, '['); for (let i = 0; i < 2; i++) await rawKey(page, ']')
    const [dwi, adc] = await paneRects(page), P = (fx, fy) => [dwi.x + dwi.w * fx, dwi.y + dwi.h * fy], a = P(0.82, 0.25), b = P(0.82, 0.75)
    await at(...a); await sleep(150); check('S1 outline on DWI', !!(await path())); await at(adc.x + adc.w / 2, adc.y + adc.h / 2); await sleep(150); check('S1 none on ADC', !(await path()))
    const m0 = await page.liveMl(); await page.click(...a); await sleep(400); const m1 = await page.liveMl(); check('S2 draw', m1 > m0, `${m0} -> ${m1} mL`)
    await page.click(...b); await sleep(400); const m2 = await page.liveMl(); await page.clickText('.edit-bar button', 'Hoàn tác'); await sleep(300); check('S3 undo', m2 > m1 && (await page.liveMl()) === m1, `${m2} -> ${await page.liveMl()}`)
    await page.click(...b); await sleep(300); await tool('Tẩy'); await page.click(...b); await sleep(400); check('S4 erase', (await page.liveMl()) === m1, await page.liveMl())
    await page.clickText('.edit-bar button', 'Lưu thành'); const c = await waitCase(doc, caseId, (x) => x.masks.length === 3 && !x.masks[0].stats.pending, 'save')
    const base = (await maskVoxels(doc, c0.masks[0].id)).set, got = (await maskVoxels(doc, c.masks[0].id)).set, add = [...got].filter((i) => !base.has(i))
    const D = niiVoxels(await (await doc.get(`/masks/${c.masks[0].id}/file`, true)).arrayBuffer()).dims, ext = (l) => [0, 1, 2].map((k) => { const v = l.map((i) => [i % D[0], Math.floor(i / D[0]) % D[1], Math.floor(i / D[0] / D[1])][k]); return `${Math.min(...v)}..${Math.max(...v)}` }).join(' '); console.log('dims', D, 'cube', ext([...base]), '| added', ext(add), '| lost', ext([...base].filter((i) => !got.has(i))), 'canvas', J([dwi, adc]))
    check('S5 saved = source + one 5 x 5 press, source kept', add.length === 25 && got.size === base.size + 25 && base.size === 125, `${base.size} + ${add.length} = ${got.size}`)
    await page.goto(`${WEB}/doctor`); await sleep(1500); check('S6 no script errors, nothing filtered', page.errors.length === 0, page.errors.slice(0, 3).join(' || '))
  } finally { page.close() }
}
/** #18 on the real worker: the status after every step, the review list, and the tag on the page. */
async function statusSuite(doc) {
  const { caseId, case: c0 } = await setup(doc), get = () => doc.get(`/cases/${caseId}`), queued = async () => (await doc.get('/cases?status=awaiting_review')).some((c) => c.id === caseId)
  const idle = (c) => !c.jobs.some((j) => ['queued', 'running'].includes(j.state)), n = c0.masks.length, before = (await maskVoxels(doc, c0.masks[0].id)).set
  check('T1 edit computed: awaiting review, and in the review list', (await get()).status === 'awaiting_review' && await queued(), (await get()).status)
  const page = await browser()
  try {
    await openCase(page, caseId); await startEdit(page); await page.stroke(); await page.clickText('.edit-bar button', 'Lưu thành')
    const c = await waitCase(doc, caseId, (x) => x.masks.length === n + 1 && idle(x), 'save'); check('T2 saved in the page', c.status === 'awaiting_review' && !c.masks[0].stats.pending && await queued(), c.status)
    await page.waitFor(`!document.querySelector('.ai-chip .pulse')`, 'job gone', 15000); const tag = await page.eval(`document.querySelector('.study-head .tag').textContent`); check('T2 the page says so without a reload', /Chờ bác sĩ duyệt/.test(tag), tag)
  } finally { page.close() }
  const model = (await doc.get('/models')).find((m) => m.is_default && m.available).name
  const job = await doc.post(`/cases/${caseId}/jobs`, { model_name: model }), s1 = (await get()).status; check('T3 AI started again: queued or running', ['queued', 'running'].includes(s1), s1)
  const st = await doc.status('POST', `/cases/${caseId}/approve`, { mask_version_id: c0.masks[0].id }); check('T3 no approval while it runs', st === 409, st)
  const c3 = await waitCase(doc, caseId, (x) => x.jobs.find((j) => j.id === job.id).state === 'succeeded', 'AI'); check('T4 AI finished: awaiting review', c3.status === 'awaiting_review', c3.status)
  const c4 = await doc.post(`/cases/${caseId}/approve`, { mask_version_id: c0.masks[0].id }); check('T5 approved, out of the list', c4.status === 'approved' && !(await queued()), c4.status)
  const st5 = await doc.status('POST', `/cases/${caseId}/jobs`, { model_name: model }); check('T5 no AI run on an approved case', st5 === 409, st5)
  const c6 = await doc.post(`/cases/${caseId}/unapprove`); check('T6 withdrawn: back in the list', c6.status === 'awaiting_review' && await queued(), c6.status)
  check('T7 the edited version did not change', [...(await maskVoxels(doc, c0.masks[0].id)).set].join() === [...before].join())
}
/** #12: floating panels. On the built app; real mouse. */
async function floatSuite(doc) {
  const { caseId } = await setup(doc), page = await browser(), J = JSON.stringify
  const PF = { l: 'Dữ liệu', r: 'Kết quả' }, url = `${WEB}/doctor/cases/${caseId}`
  const stored = () => page.eval(`(() => { const k = Object.keys(localStorage).filter((k) => k.startsWith('workspace:') && k !== 'workspace:other'); return k.length ? { key: k[0], ...JSON.parse(localStorage.getItem(k[0])) } : null })()`)
  const ui = () => page.eval(`(() => { const q = (r) => ({ x: r.x, y: r.y, w: r.width, h: r.height }), s = q(document.querySelector('.vw').getBoundingClientRect()); const p = (k) => { const e = document.querySelector('.panel.' + k); if (e.hidden) return null; const r = q(e.getBoundingClientRect()); return { mode: ['push', 'overlay', 'float'].find((m) => e.classList.contains(m)), x: Math.round(r.x - s.x), y: Math.round(r.y - s.y), w: Math.round(r.w), h: Math.round(r.h), in: r.x >= s.x - 1 && r.y >= s.y - 1 && r.x + r.w <= s.x + s.w + 1 && r.y + r.h <= s.y + s.h + 1, front: e.classList.contains('front'), note: !!e.querySelector('.panel-fallback') } }; return { l: p('l'), r: p('r'), s, name: document.querySelector('[popovertarget=ws-menu]').textContent } })()`)
  const menu = async (text) => { await page.clickText('.study-head button', 'Workspace'); const ok = await page.clickText('.ws-menu button', text); await sleep(400); return ok }
  const mode = async (k, i) => { await page.eval(`document.querySelectorAll('.panel.${k} .panel-head .seg button')[${i}].click()`); await sleep(300) }
  const toggle = (k) => page.clickText('.study-head button', PF[k])
  const at = (k, css) => page.eval(`(() => { const r = document.querySelector('.panel.${k} ${css}').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })()`)
  const pull = async (k, css, dx, dy, o) => { const p = await at(k, css); await dragOn(page, p.x, p.y, dx, dy, o); await sleep(300); return ui() }
  const watch = () => page.eval(`(() => { window.__g = { draws: 0, sizes: 0 }; if (!window.__patched) { window.__patched = 1; const P = WebGL2RenderingContext.prototype; for (const k of ['drawArrays', 'drawElements', 'clear']) { const f = P[k]; P[k] = function (...a) { window.__g.draws++; return f.apply(this, a) } } } document.querySelectorAll('.vw canvas').forEach((c) => { c.__tag = 1; let first = true; new ResizeObserver(() => { if (first) first = false; else window.__g.sizes++ }).observe(c) }) })()`)
  const g = () => page.eval(`({ ...window.__g, same: [...document.querySelectorAll('.vw canvas')].filter((c) => c.clientWidth).every((c) => c.__tag === 1) })`)
  const read = async () => J({ p: await probeMm(page), wl: await wlPanes(page), v: await shownVersion(page), s: await page.eval(`[...document.querySelectorAll('.viewer-tools .seg > span')].map((e) => e.textContent).join()`), lay: await page.eval(`document.querySelector('.grid-select').value`) })
  const ready = async () => { await page.waitFor(`document.querySelector('.vw-loc')?.textContent`, 'viewer', 90000); await sleep(800) }
  const path = () => page.eval(`document.querySelector('.brush path')?.getAttribute('d') ?? ''`)
  const menuB = (t) => page.eval(`[...document.querySelectorAll('.ws-menu button')].find((b) => b.textContent.includes('${t}'))?.disabled`)
  try {
    await openCase(page, caseId); await ready(); const [c0] = await paneRects(page)
    await page.click(c0.x + c0.w * 0.42, c0.y + c0.h * 0.6); await dragOn(page, c0.x + c0.w * 0.4, c0.y + c0.h * 0.6, 30, 15, { button: 'right', buttons: 2 }); await press(page, '+'); await sleep(400)
    let r0 = await read()
    // each panel alone
    for (const k of ['l', 'r']) {
      if (k === 'l') { await toggle('r'); await toggle('l') } else { await toggle('l'); await toggle('r') }
      const wide = (await ui()).s.w; await mode(k, 2); let u = await ui(), q = u[k]
      check(`F1 ${k}: floats, inside, the picture has the whole width`, q.mode === 'float' && q.in && u.s.w === 1920 && (k === 'l' || wide === 1920 - 340), J(u))
      await watch(); u = await pull(k, 'h2', k === 'l' ? 300 : -300, 120); let d = u[k]
      check(`F2 ${k}: follows the mouse exactly, size kept`, d.x - q.x === (k === 'l' ? 300 : -300) && d.y - q.y === 120 && d.w === q.w && d.h === q.h, J([q, d]))
      for (const [grip, dx, dy, test] of [['e', 40, 30, (a, b) => b.w === a.w + 40 && b.h === a.h && b.x === a.x], ['w', -30, 0, (a, b) => b.w === a.w + 30 && b.x === a.x - 30], ['s', 0, -60, (a, b) => b.h === a.h - 60 && b.y === a.y && b.w === a.w], ['br', -20, 25, (a, b) => b.w === a.w - 20 && b.h === a.h + 25 && b.x === a.x], ['bl', 20, -25, (a, b) => b.w === a.w - 20 && b.h === a.h - 25 && b.x === a.x + 20], ['n', 15, -30, (a, b) => b.h === a.h + 30 && b.y === a.y - 30 && b.x === a.x && b.w === a.w], ['tl', 20, 25, (a, b) => b.w === a.w - 20 && b.x === a.x + 20 && b.h === a.h - 25 && b.y === a.y + 25], ['tr', 20, -15, (a, b) => b.w === a.w + 20 && b.x === a.x && b.h === a.h + 15 && b.y === a.y - 15]]) {
        const a = (await ui())[k], b = (await pull(k, `.panel-grip.${grip}`, dx, dy))[k]; check(`F3 ${k}: pulling ${grip}`, test(a, b), J([a, b])) }
      { // the top side: limits, cursors, and the title bar keeps its own controls
        const cur = await page.eval(`['n','s','w','e','tl','br','tr','bl'].map((g) => getComputedStyle(document.querySelector('.panel.${k} .panel-grip.' + g)).cursor).join()`); check(`F3 ${k}: cursors`, cur === 'ns-resize,ns-resize,ew-resize,ew-resize,nwse-resize,nwse-resize,nesw-resize,nesw-resize', cur)
        const bad = `(() => { const out = []; for (const b of document.querySelectorAll('.panel.${k} .panel-head button')) { const r = b.getBoundingClientRect(); for (const x of [r.left + 1, (r.left + r.right) / 2, r.right - 1]) for (const y of [r.top + 1, (r.top + r.bottom) / 2, r.bottom - 1]) { const e = document.elementFromPoint(x, y); if (!b.contains(e) && e?.classList.contains('panel-grip')) out.push(b.title + e.className) } } return out.join() })()`
        check(`F3 ${k}: no grip over a title-bar button`, (await page.eval(bad)) === '', await page.eval(bad))
        const a = (await ui())[k]; let b = (await pull(k, '.panel-grip.tl', -3000, -3000))[k]; check(`F4 ${k}: top left corner to the limits, opposite corner fixed`, b.in && b.y === 0 && b.x + b.w === a.x + a.w && b.y + b.h === a.y + a.h && (b.x === 0 || b.w === (k === 'l' ? 460 : 560)), J([a, b]))
        const bar = await page.eval(`(() => { const r = document.querySelector('.panel.${k}').getBoundingClientRect(); return [...document.querySelectorAll('.viewer-tools button, .viewer-tools select, .viewer-tools input')].filter((e) => { const q = e.getBoundingClientRect(); return q.width && document.elementFromPoint(q.x + q.width / 2, q.bottom - 1)?.closest('.panel') }).length })()`); check(`F4 ${k}: at the top, the grip covers no viewer tool`, bar === 0, bar)
        b = (await pull(k, '.panel-grip.n', 0, 3000))[k]; check(`F4 ${k}: top edge to the smallest height, bottom fixed`, b.h === 300 && b.y + b.h === a.y + a.h, J([a, b]))
        b = (await pull(k, '.panel-grip.tr', -3000, 3000))[k]; check(`F4 ${k}: top right corner to the smallest width`, b.w === (k === 'l' ? 250 : 300) && b.h === 300 && b.y + b.h === a.y + a.h, J(b))
        const st = J((await stored()).current[k]); check(`F4 ${k}: saved as drawn`, ['x', 'y', 'w', 'h'].every((q) => JSON.parse(st)[q] === b[q]), st)
      }
      for (const [dx, dy] of [[-3000, -3000], [3000, 3000]]) { u = await pull(k, 'h2', dx, dy); check(`F4 ${k}: thrown ${dx < 0 ? 'up left' : 'down right'}: stops at the edge, all inside`, u[k].in && (dx < 0 ? u[k].x === 0 && u[k].y === 0 : Math.abs(u[k].x + u[k].w - u.s.w) <= 1 && Math.abs(u[k].y + u[k].h - u.s.h) <= 1), J(u[k])) }
      await pull(k, 'h2', -3000, -3000); u = await pull(k, '.panel-grip.br', 3000, 3000); check(`F4 ${k}: largest size`, u[k].w === (k === 'l' ? 460 : 560) && u[k].in && Math.abs(u[k].h - u.s.h) <= 1, J(u[k]))
      u = await pull(k, '.panel-grip.br', -3000, -3000); check(`F4 ${k}: smallest size`, u[k].w === (k === 'l' ? 250 : 300) && u[k].h === 300, J(u[k]))
      d = await g(); check(`F5 ${k}: nothing redrawn, resized or rebuilt by 20 drags`, d.draws === 0 && d.sizes === 0 && d.same, J(d)); check(`F5 ${k}: crosshair, slice, W/L, version, layout kept`, (await read()) === r0, await read())
      if (k === 'l') { await press(page, 'ArrowDown'); await press(page, 'ArrowUp'); r0 = await read(); await mode(k, 0); await mode(k, 2); const ctl = await g(); check('F5 control: the counters do see a slice change and a Push', ctl.draws > 0 && ctl.sizes > 0, J(ctl)) }
      await page.eval(`document.querySelector('.panel.${k} h2').focus()`); const a = (await ui())[k]; for (const [key, m] of [['ArrowRight', 0], ['ArrowDown', 0], ['ArrowDown', 8]]) await rawKey(page, key, m); const b = (await ui())[k]
      check(`F6 ${k}: arrow keys move, with Shift resize, the slice stays`, b.x === a.x + 16 && b.y === a.y + 16 && b.h === a.h + 16 && (await read()) === r0, J([a, b]))
    }
    // what is under a floating panel gets nothing
    await pull('r', 'h2', -700, 100); let body = await at('r', '.panel-body'); const b0 = await read(); await wheelAt(page, body.x, body.y, 240); await wheelAt(page, body.x, body.y - 1, 900); await page.click(body.x, body.y); await dragOn(page, body.x, body.y, 10, 5, { button: 'right', buttons: 2 }); const hd = await at('r', 'h2'); await wheelAt(page, hd.x, hd.y, 240); await page.click(hd.x, hd.y)
    check('F7 wheel, click and right-drag on it do not reach the viewer', (await read()) === b0, `${b0} ${await read()}`)
    const pre = J((await stored()).current); await page.click(hd.x, hd.y); check('F7 a click on the title is not a move', J((await stored()).current) === pre)
    const sc = await page.eval(`(() => { const b = document.querySelector('.panel.r .panel-body:not([hidden])'); b.scrollTop = 9999; const s = b.scrollTop; return { s, over: b.scrollHeight - b.clientHeight } })()`); check('F7 its content scrolls on its own', sc.over <= 0 || sc.s > 0, J(sc))
    // both, overlapping
    await toggle('l'); await mode('l', 2); let u = await ui(); await pull('l', 'h2', u.r.x - u.l.x + 60, u.r.y - u.l.y + 60); u = await ui(); check('F8 both float and overlap', u.l.mode === 'float' && u.r.mode === 'float' && u.l.x < u.r.x + u.r.w && u.l.y < u.r.y + u.r.h && u.l.front && !u.r.front, J(u))
    const top = (x, y) => page.eval(`document.elementFromPoint(${x}, ${y}).closest('.panel')?.classList.contains('l') ? 'l' : 'r'`), ox = u.s.x + u.l.x + 60, oy = u.s.y + u.l.y + 60; const t1 = await top(ox, oy); await page.click(u.s.x + u.r.x + 20, u.s.y + u.r.y + 16); const t2 = await top(ox, oy); await page.shot('float-both'); check('F8 the one being used is on top', t1 === 'l' && t2 === 'r', t1 + t2)
    // modes
    for (const i of [0, 1, 2, 0, 2]) { await mode('l', i); u = await ui(); if (u.l.mode !== ['push', 'overlay', 'float'][i]) check('F9 mode ' + i, false, J(u)) } const back = (await ui()).l; check('F9 push, overlay and back: the place is remembered', back.mode === 'float' && (await read()) === b0, J(back))
    // Custom
    check('F10 nothing saved as Custom so far', (await stored()).custom === null); await menu('Lưu thành Custom'); u = await ui(); const cust = J((await stored()).custom), mine = J([u.l.x, u.l.y, u.l.w, u.l.h, u.r.x, u.r.y, u.r.w, u.r.h, u.l.mode, u.r.mode]); const pos = (v) => J([v.l.x, v.l.y, v.l.w, v.l.h, v.r.x, v.r.y, v.r.w, v.r.h, v.l.mode, v.r.mode])
    check('F10 saved', /Custom/.test(u.name) && !/•/.test(u.name)); const ht = await at('l', 'h2'); console.log('under the pointer:', await top(ht.x, ht.y)); await toggle('l'); await toggle('l'); check('F8 closing and opening a covered panel brings it to the front', (await top(ht.x, ht.y)) === 'l'); await pull('l', 'h2', 90, 40); u = await ui(); check('F10 moving marks it, Custom itself untouched', /Custom •/.test(u.name) && J((await stored()).custom) === cust)
    await page.goto(url); await ready(); const moved = pos(u); check('F10 reload: the moved layout is back, still marked', pos(await ui()) === moved && /Custom •/.test((await ui()).name)); await menu('Reading'); u = await ui(); check('F10 Reading puts the panels back', !u.l && u.r.mode === 'push' && u.r.w === 340 && !/•/.test(u.name), J(u))
    await menu('Custom'); check('F10 Custom brings back modes, places and sizes', pos(await ui()) === mine, pos(await ui()) + mine); await pull('r', '.panel-grip.s', 0, 50); await pull('r', '.panel-grip.n', 0, 30); await pull('r', '.panel-grip.tl', 20, 10); const upd = pos(await ui()); await menu('Cập nhật Custom'); await menu('Focus'); await menu('Custom'); check('F10 Update Custom', pos(await ui()) === upd && J((await stored()).custom) !== cust)
    await menu('Reading'); await mode('r', 2); await mode('r', 0); check('F10 floated and pushed back: not marked as changed', !/•/.test((await ui()).name), (await ui()).name)
    // Custom from before this version, broken numbers, another account
    const key = (await stored()).key, oldC = { l: { open: true, mode: 'push', w: 300 }, r: { open: true, mode: 'overlay', w: 400 } }
    await page.eval(`localStorage.setItem('${key}', ${J(J({ preset: 'custom', current: oldC, custom: oldC }))}); localStorage.setItem('workspace:other', ${J(J({ preset: 'focus', current: oldC, custom: null }))})`); await page.goto(url); await ready(); u = await ui()
    check('F11 Custom from an older version survives, unmarked', /Custom/.test(u.name) && !/•/.test(u.name) && u.l.mode === 'push' && u.l.w === 300 && u.r.mode === 'overlay' && u.r.w === 400, J(u)); await mode('r', 2); u = await ui(); check('F11 its panel can float', u.r.mode === 'float' && u.r.in && u.r.h > 300, J(u.r)); check('F11 and its Custom is still there', (await stored()).custom.r.mode === 'overlay' && (await stored()).custom.l.w === 300)
    // small windows: overlay for now, nothing overwritten
    await menu('Reading'); await toggle('l'); await mode('l', 2); await mode('r', 2); await pull('r', 'h2', -200, 150); await pull('r', '.panel-grip.s', 0, 200); u = await ui(); const full = pos(u), saved = J((await stored()).current)
    for (const [w, h] of [[1440, 780], [1366, 648], [1120, 620]]) { await page.size(w, h); await sleep(700); u = await ui(); const sr = await page.eval(`document.documentElement.scrollHeight <= innerHeight && document.documentElement.scrollWidth <= innerWidth`); check(`F12 ${w}x${h}: floating, all inside, no page scroll`, u.l.mode === 'float' && u.r.mode === 'float' && u.l.in && u.r.in && sr, J(u)); await page.shot('float-' + w) }
    await page.size(1024, 700); await sleep(700); u = await ui(); check('F12 1024: overlay for now, and it says so', u.l.mode === 'overlay' && u.r.mode === 'overlay' && u.l.note && u.r.note, J(u)); await page.size(1920, 950); await sleep(800); check('F12 wide again: same places; nothing was saved meanwhile', pos(await ui()) === full && J((await stored()).current) === saved, full + pos(await ui()))
    // safety notes stay visible; layouts
    await page.eval(`document.querySelector('.viewer-tools label.check input').click()`); await sleep(400); const n = await page.eval(`(() => { const r = document.querySelector('.vw-hidden').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })()`); let p = await at('r', 'h2'); await pull('r', 'h2', n.x - p.x, n.y - p.y)
    const over = await page.eval(`(() => { const e = document.querySelector('.vw-hidden'), q = document.querySelector('.panel.r'); e.style.pointerEvents = 'auto'; const hit = document.elementFromPoint(${n.x}, ${n.y}); e.style.pointerEvents = ''; const r = q.getBoundingClientRect(); return { hit: hit === e, covered: r.x < ${n.x} && r.right > ${n.x} && r.y < ${n.y} } })()`); check('F13 "mask hidden" stays on top of a panel put over it', over.hit && over.covered, J(over)); await page.eval(`document.querySelector('.viewer-tools label.check input').click()`)
    u = await ui(); const bars = await page.eval(`['.study-head h1', '.viewer-tools', '.study-status'].every((c) => { const r = document.querySelector(c).getBoundingClientRect(); return !document.elementFromPoint(r.x + Math.min(20, r.width / 2), r.y + r.height / 2).closest('.panel') })`); check('F13 patient code, tools and status line never covered', bars)
    for (const lay of ['mpr', 'quad', 'dual']) { await setLayout(page, lay); await watch(); const k0 = await read(); u = await pull('r', 'h2', -60, 40); await pull('r', 'h2', 60, -40); const d = await g(); check(`F14 ${lay}: dragging leaves the viewer alone`, u.r.in && d.draws === 0 && d.sizes === 0 && d.same && (await read()) === k0, J(d)); await page.shot('float-' + lay) }
    // editing under floating panels
    await menu('Reading'); await toggle('l'); await mode('l', 2); await mode('r', 2); await pull('l', 'h2', 0, 200); await pull('r', 'h2', 0, 250); await startEdit(page); await page.eval(`document.activeElement.blur()`); u = await ui(); check('F15 starting an edit keeps the floating left panel', u.l?.mode === 'float')
    const base = (await maskVoxels(doc, (await doc.get(`/cases/${caseId}`)).masks[0].id)).set; const [dwi] = await paneRects(page), P = [dwi.x + dwi.w * 0.82, dwi.y + dwi.h * 0.2]; for (let i = 0; i < 12; i++) await rawKey(page, '['); for (let i = 0; i < 2; i++) await rawKey(page, ']'); await page.eval(`[...document.querySelectorAll('.edit-bar .seg button')].find((b) => b.textContent === 'Vuông').click()`)
    await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: P[0], y: P[1] }); await sleep(150); const o1 = await path(); p = await at('l', '.panel-body'); await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y }); await sleep(150); const o2 = await path(); const hit = await page.eval(`(() => { const r = document.querySelector('.panel.l').getBoundingClientRect(), v = document.querySelector('.vw').getBoundingClientRect(); return r.x >= v.x && r.right < v.x + v.width / 2 })()`); check('F15 brush outline on DWI, gone over a panel that lies on DWI', !!o1 && !o2 && hit, `${!!o1} ${!!o2} ${hit}`)
    await page.click(...P); await sleep(400); const ml = await page.liveMl(); await watch(); const k1 = await read()
    await pull('l', 'h2', 220, -60); await pull('l', '.panel-grip.br', 60, -40); await pull('l', '.panel-grip.n', 0, 40); await pull('l', '.panel-grip.tl', -30, -20); await pull('l', '.panel-grip.tr', 20, 10); p = await at('l', '.panel-body'); await wheelAt(page, p.x, p.y, 300); await dragOn(page, p.x, p.y, 20, 10); await mode('l', 0); await mode('l', 2); await toggle('l'); await toggle('l'); await page.size(1024, 700); await sleep(600); await page.size(1920, 950); await sleep(700)
    check('F16 unsaved stroke: move, resize, scroll, modes, close, small window: same volume, still marked unsaved', (await page.liveMl()) === ml && await page.editing() && await page.eval(`!!document.querySelector('.edit-bar .dirty')`) && (await g()).same && (await read()) === k1, `${ml} ${await page.liveMl()} ${k1} ${await read()}`)
    await page.click(...P); await page.eval(`document.querySelector('.panel.l summary, .panel.l button:not(:disabled)')?.focus()`); await rawKey(page, 'z', 2); await sleep(200); check('F16 Ctrl+Z with the focus in a floating panel', (await page.liveMl()) === ml, await page.liveMl())
    // a stroke that runs into a panel ends there; typing in a panel is only typing
    u = await ui(); const Lx = u.s.x + u.l.x + u.l.w, Ly = u.s.y + u.l.y + 150; const s0 = await page.liveMl(); await dragOn(page, Lx + 60, Ly, -140, 0); const s1 = await page.liveMl(); await page.clickText('.edit-bar button', 'Hoàn tác'); await sleep(300); check('F17 a stroke into a panel stops at its edge and is one undo step', s1 >= s0 && (await page.liveMl()) === s0, `${s0} ${s1} ${await page.liveMl()}`)
    await page.clickText('.tabs button', 'Phiên bản'); await page.eval(`(() => { const i = document.createElement('textarea'); i.id = 'tt'; document.querySelector('.panel.r .panel-body:not([hidden])').append(i); i.focus() })()`); const sz = () => page.eval(`document.querySelector('.edit-bar input[type=range]').value`), z0 = await sz(), k2 = await read(); for (const k of ['[', ']', 'e', 'm', 'r', '1']) await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, text: k }); check('F17 typing in a panel triggers no shortcut', (await page.eval(`document.getElementById('tt').value`)) === '[]emr1' && (await sz()) === z0 && (await read()) === k2); await page.eval(`document.getElementById('tt').remove()`)
    await page.shot('float-edit')
    // leaving asks, a failed save keeps everything, then saved = drawn
    page.dialogs.length = 0; page.dialogAccept = false; await page.clickText('.study-head a', '←'); check('F18 leaving with an unsaved stroke asks', page.dialogs.length === 1 && await page.editing(), page.dialogs.join())
    let cut = true; page.on((m, q) => { if (m === 'Fetch.requestPaused') page.send(cut && q.request.method === 'POST' && /masks$/.test(q.request.url) ? 'Fetch.failRequest' : 'Fetch.continueRequest', cut && q.request.method === 'POST' && /masks$/.test(q.request.url) ? { requestId: q.requestId, errorReason: 'ConnectionFailed' } : { requestId: q.requestId }).catch(() => {}) }); await page.send('Fetch.enable', { patterns: [{ urlPattern: '*/api/*' }] })
    await page.clickText('.edit-bar button', 'Lưu thành'); await sleep(2500); await pull('l', 'h2', 30, 30); const er = await page.eval(`(() => { const e = document.querySelector('.study-bars .form-error'); if (!e) return null; const r = e.getBoundingClientRect(); return !document.elementFromPoint(r.x + 30, r.y + r.height / 2).closest('.panel') })()`); check('F18 failed save: message visible, drawing kept', er === true && (await page.liveMl()) === ml && (await doc.get(`/cases/${caseId}`)).masks.length === 2, `${er} ${await page.liveMl()}`); cut = false; await page.send('Fetch.disable')
    await page.clickText('.edit-bar button', 'Lưu thành'); const c = await waitCase(doc, caseId, (x) => x.masks.length === 3 && !x.masks[0].stats.pending, 'save'), got = (await maskVoxels(doc, c.masks[0].id)).set, add = [...got].filter((i) => !base.has(i)); check('F18 saved = source + the one 5 x 5 press', add.length === 25 && got.size === base.size + 25 && /v2/.test(c.masks[0].note), `${base.size} + ${add.length} = ${got.size}`)
    // the approval form in the smallest panel: its buttons can be reached
    await page.waitFor(`![...document.querySelectorAll('.panel.r .panel-foot button')].some((b) => /Duyệt/.test(b.textContent) && b.disabled)`, 'approve ready', 20000); await pull('r', '.panel-grip.s', 0, -900); await page.clickText('.panel.r .panel-foot button', 'Duyệt'); await sleep(400); const f = await page.eval(`(() => { const b = [...document.querySelectorAll('.panel.r .panel-foot button')].find((x) => /Xác nhận/.test(x.textContent)); if (!b) return null; b.scrollIntoView({ block: 'nearest' }); const r = b.getBoundingClientRect(), p = document.querySelector('.panel.r').getBoundingClientRect(); return { h: p.height, in: r.bottom <= p.bottom + 1 && r.top >= p.top, hit: b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) } })()`); await page.shot('float-approve'); check('F19 smallest panel: the approval button can be reached', f?.in && f.hit && f.h === 300, J(f))
    const other = await page.eval(`localStorage.getItem('workspace:other')`); check('F20 the other account\'s layout was never touched', other === J({ preset: 'focus', current: oldC, custom: null }))
    check('F21 no script errors', page.errors.filter((e) => !/Failed to fetch|ERR_/.test(e)).length === 0, page.errors.slice(0, 3).join(' || '))
  } catch (e) { await page.shot('float-fail'); throw e } finally { page.close() }
}
async function saveFailSuite(doc) {
  const { caseId } = await setup(doc), page = await browser(), n = async () => (await doc.get(`/cases/${caseId}`)).masks.length, J = JSON.stringify
  let post = null, refresh = null, drop = false, posts = 0, get = null
  const reply = (q, code) => page.send('Fetch.fulfillRequest', { requestId: q.requestId, responseCode: code, responseHeaders: [{ name: 'content-type', value: 'application/json' }], body: Buffer.from('{"detail":"test"}').toString('base64') })
  const apply = (q, how) => how === 'net' ? page.send('Fetch.failRequest', { requestId: q.requestId, errorReason: 'ConnectionFailed' }) : typeof how === 'number' ? reply(q, how) : how === 'hang' ? null : page.send('Fetch.continueRequest', { requestId: q.requestId })
  page.on((m, q) => {
    if (m !== 'Fetch.requestPaused') return
    const u = q.request.url, isPost = /\/masks$/.test(u) && q.request.method === 'POST'
    if (q.responseStatusCode !== undefined || q.responseErrorReason) return void (isPost && drop ? page.send('Fetch.failRequest', { requestId: q.requestId, errorReason: 'ConnectionReset' }) : page.send('Fetch.continueRequest', { requestId: q.requestId })).catch(() => {})
    if (isPost) { posts++; const how = Array.isArray(post) ? post.shift() : post; apply(q, how)?.catch(() => {}) }
    else apply(q, /refresh$/.test(u) ? refresh : get)?.catch(() => {})
  })
  const save = async (ms = 1800) => { await page.clickText('.edit-bar button', 'Lưu thành'); await sleep(ms) }
  const err = () => page.eval(`document.querySelector('.study-bars .form-error')?.textContent ?? ''`)
  const st = async () => J({ ml: await page.liveMl(), mm: await probeMm(page), base: /v2/.test(await page.eval(`document.querySelector('.edit-bar').textContent`)), dirty: await page.eval(`!!document.querySelector('.edit-bar .dirty')`), at: await page.eval('location.pathname') })
  const idle = () => waitCase(doc, caseId, (x) => !x.masks[0].stats.pending && !x.jobs.some((j) => ['queued', 'running'].includes(j.state)), 'recompute')
  try {
    await openCase(page, caseId); await startEdit(page); await page.stroke(); const s0 = await st(), n0 = await n()
    await page.send('Fetch.enable', { patterns: [{ urlPattern: '*/api/v1/*', requestStage: 'Request' }, { urlPattern: '*/api/v1/cases/*/masks', requestStage: 'Response' }] })
    for (const [name, p, r, want] of [['offline', 'net', null, /mất kết nối/], ['server error 500', 500, null, /máy chủ gặp lỗi \(500\)/], ['gateway 502', 502, null, /\(502\)/], ['gateway 504', 504, null, /\(504\)/],
      ['token expired, refresh offline', 401, 'net', /mất kết nối/], ['token expired, refresh 503', 401, 503, /\(503\)/], ['token expired, refresh 429', 401, 429, /test/], ['refused 409', 409, null, /test/]]) {
      post = p; refresh = r; await save(); check(`X1 ${name}: drawing, version, crosshair kept, reason shown`, await page.editing() && (await st()) === s0 && want.test(await err()), `${await st()} | ${await err()}`)
    }
    get = 'net'; post = null; await save(); check('X2 still offline when trying again: kept', await page.editing() && (await st()) === s0 && /mất kết nối/.test(await err()), await err()); get = null
    check('X2 none of that made a version', (await n()) === n0)
    // Expired token, working refresh: saved with one press
    const bits = await page.liveMl(); posts = 0; post = [401, null]; refresh = null; await save(3000); let c = await idle()
    check('X3 token expired, refresh works: saved at the first press', !(await page.editing()) && c.masks.length === n0 + 1 && posts === 2 && Math.abs(c.masks[0].stats.volume_ml - bits) <= 0.005 && /v2/.test(c.masks[0].note), `${c.masks.length} versions, ${posts} posts, ${c.masks[0].stats.volume_ml} vs ${bits}`)
    // The server saved, the answer was lost
    await page.goto(`${WEB}/doctor/cases/${caseId}`); await page.waitFor(`!!document.querySelector('.vw canvas') && !document.querySelector('.vw-status')`, 'viewer'); await sleep(1500); await startEdit(page); await page.stroke(0.08); post = null; drop = true; const n1 = await n(), ml1 = await page.liveMl()
    await save(); check('X4 saved on the server, answer lost: drawing kept', await page.editing() && (await page.liveMl()) === ml1 && (await n()) === n1 + 1 && /mất kết nối/.test(await err()), await err())
    drop = false; posts = 0; await idle(); await save(2500); c = await idle(); check('X4 pressing Save again finds it: no second version, editor closed', !(await page.editing()) && c.masks.length === n1 + 1 && posts === 0, `${c.masks.length} versions, ${posts} posts`)
    check('X4 the found version is the one shown', (await shownVersion(page)).includes(`v${c.masks[0].version_no}`), await shownVersion(page))
    // Same, but drawn on before the second try: that is a new version
    await sleep(1500); await startEdit(page); await page.stroke(0.12); drop = true; await save(); drop = false; await idle(); await page.stroke(0.16); const ml2 = await page.liveMl(), n2 = await n(); await save(3000); c = await idle()
    check('X5 drawn on before trying again: the new drawing is saved', c.masks.length === n2 + 1 && Math.abs(c.masks[0].stats.volume_ml - ml2) <= 0.005, `${c.masks.length} of ${n2 + 1}, ${c.masks[0].stats.volume_ml} vs ${ml2}`)
    // While the save is on its way
    await sleep(1500); await startEdit(page); await page.stroke(0.2); const ml3 = await page.liveMl(); post = 'hang'; page.clickText('.edit-bar button', 'Lưu thành'); await sleep(1500); await page.stroke(-0.1); await press(page, 'z', 2)
    check('X6 no drawing or undo while saving', (await page.liveMl()) === ml3 && /Đang lưu/.test(await page.eval(`document.querySelector('.edit-bar .btn-primary').textContent`)), `${ml3} ${await page.liveMl()}`)
    await sleep(60000); check('X6 no answer for a minute: gives up, drawing kept', await page.editing() && (await page.liveMl()) === ml3 && /không phản hồi/.test(await err()), await err())
    await page.stroke(-0.1); check('X6 and drawing works again', (await page.liveMl()) !== ml3, `${ml3} ${await page.liveMl()}`)
    // The server really refuses the session: access protection first (the drawing is lost, a known limit)
    post = 401; refresh = 401; await save(2500); check('X7 session refused by the server: signed out, pictures gone', (await page.eval('location.pathname')) === '/login' && !(await page.eval(`!!document.querySelector('canvas')`)), await page.eval('location.pathname'))
    check('X8 no script errors', !page.errors.length, page.errors.slice(0, 3).join(' || '))
  } finally { page.close() }
}
/** Result tabs exist from the right-panel redesign on; before it everything is on one page. */
const openTab = async (page, name) => { await page.clickText('[role=tab]', name); await sleep(200) }

const doc = client((await login(USER, PW)).token)
try {
  if (MODE === 'portal') await portal(doc)
  else if (MODE === 'dual') await dualSuite(doc)
  else if (MODE === 'savefail') await saveFailSuite(doc)
  else if (MODE === 'smoke') await smokeSuite(doc)
  else if (MODE === 'status') await statusSuite(doc)
  else if (MODE === 'float') await floatSuite(doc)
  else if (MODE === 'workspace') await workspaceSuite(doc)
  else throw new Error('unknown suite: ' + MODE)
} catch (e) { check('script error', false, e.message) }
const failed = results.filter(([, ok]) => !ok).length
console.log(`\n${MODE}: ${results.length - failed}/${results.length} passed`)
process.exit(failed ? 1 : 0)
