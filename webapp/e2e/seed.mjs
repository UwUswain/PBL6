// Seeds the stub stack: two doctor accounts and the patient ISLES0002 (used by the workspace and dual suites).
// The MRI comes from your local copy of ISLES-2022; nothing of it is in the repository.
// node webapp/e2e/seed.mjs   with PBL6_ADMIN_PW (the stack's bootstrap admin), PBL6_USER, PBL6_USER2, PBL6_PW and ISLES_DIR
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const e = process.env, B = (e.WEB ?? 'http://127.0.0.1:8091') + '/api/v1'
const ISLES = e.ISLES_DIR ?? 'data/raw/ISLES-2022', CASE = 'sub-strokecase0002'
if (!e.PBL6_ADMIN_PW || !e.PBL6_USER || !e.PBL6_USER2 || !e.PBL6_PW) throw new Error('set PBL6_ADMIN_PW, PBL6_USER, PBL6_USER2, PBL6_PW (README.md)')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const api = async (m, p, t, b) => {
  const r = await fetch(B + p, { method: m, headers: { ...(b && !(b instanceof FormData) ? { 'content-type': 'application/json' } : {}), ...(t ? { authorization: 'Bearer ' + t } : {}) }, body: b instanceof FormData ? b : b && JSON.stringify(b) })
  const x = await r.text(); if (!r.ok) throw new Error(`${m} ${p}: ${r.status} ${x.slice(0, 200)}`); return x ? JSON.parse(x) : null
}
const login = async (u, p) => (await api('POST', '/auth/login', null, { username: u, password: p })).access_token
const form = (path) => { const d = new FormData(); d.append('file', new Blob([readFileSync(path)]), path.split(/[\\/]/).pop()); return d }

const admin = await login(e.PBL6_ADMIN ?? 'admin', e.PBL6_ADMIN_PW)
const users = await api('GET', '/admin/users', admin)
for (const u of [e.PBL6_USER, e.PBL6_USER2]) {
  if (users.some((x) => x.username === u)) { console.log(`${u}: exists`); continue }
  const r = await api('POST', '/admin/users', admin, { username: u, display_name: u, role: 'doctor' })
  const t = await login(u, r.temporary_password)
  await api('POST', '/auth/change-password', t, { current_password: r.temporary_password, new_password: e.PBL6_PW })
  console.log(`${u}: created`)
}

const doc = await login(e.PBL6_USER, e.PBL6_PW)
if ((await api('GET', '/patients?q=ISLES0002', doc)).some((p) => p.code === 'ISLES0002')) { console.log('ISLES0002: exists'); process.exit() }
const p = await api('POST', '/patients', doc, { code: 'ISLES0002' }), c = await api('POST', `/patients/${p.id}/cases`, doc, { notes: 'stub stack' })
const file = (dir, kind) => join(ISLES, ...(dir === 'derivatives' ? ['derivatives', CASE, 'ses-0001'] : [CASE, 'ses-0001', dir]), `${CASE}_ses-0001_${kind}.nii.gz`)
for (const [m, path] of [['dwi', file('dwi', 'dwi')], ['adc', file('dwi', 'adc')], ['flair', file('anat', 'FLAIR')]]) await api('PUT', `/cases/${c.id}/volumes/${m}`, doc, form(path))
const models = await api('GET', '/models', doc), model = models.find((m) => m.is_default && m.available) ?? models.find((m) => m.available)
await api('POST', `/cases/${c.id}/jobs`, doc, { model_name: model.name })  // the stub's fixed blob, a few seconds
const get = () => api('GET', `/cases/${c.id}`, doc)
for (let i = 0; i < 90 && !(await get()).masks.length; i++) await sleep(1000)
await api('POST', `/cases/${c.id}/masks`, doc, form(file('derivatives', 'msk')))  // v2: the expert label as a doctor version
for (let i = 0; i < 60 && (await get()).masks[0].stats?.pending; i++) await sleep(1000)
console.log('ISLES0002:', (await get()).masks.map((m) => `v${m.version_no} ${m.source} ${m.stats.volume_ml} mL`).join(', '))
