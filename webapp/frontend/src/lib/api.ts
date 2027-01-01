// API client. The access token lives only in memory (never localStorage); the refresh token is an
// httpOnly cookie the browser sends to /api/v1/auth/* by itself.

export type Role = 'admin' | 'doctor' | 'patient'

export interface User {
  id: string
  username: string
  display_name: string
  role: Role
  is_active: boolean
  must_change_password: boolean
  created_at: string
}

interface TokenOut {
  access_token: string
  expires_in: number
  user: User
}

export class ApiError extends Error {
  status: number
  retryAfter?: number
  code?: string  // stable error code from the API (backend app/errors.py), next to the English message
  constructor(status: number, message: string, retryAfter?: number, code?: string) {
    super(message)
    this.status = status
    this.retryAfter = retryAfter
    this.code = code
  }
}

const codeOf = (body: unknown) => { const c = (body as { code?: unknown } | null)?.code; return typeof c === 'string' ? c : undefined }

let accessToken: string | null = null
let userId: string | null = null  // whose session this tab shows
let refreshing: Promise<User | null> | null = null
/** Why a session ended: refused by the server (expired, disabled, password changed, token reuse) or now held by another account. */
export type SessionEnd = 'refused' | 'other-account'
let onSessionEnd: (why: SessionEnd) => void = () => {}
let onReauth: () => Promise<boolean> = async () => false
let reauthing: Promise<boolean> | null = null
let otherAccount = false  // the last refresh found this browser's session on another account

export function setSessionEndHandler(fn: (why: SessionEnd) => void) {
  onSessionEnd = fn
}

/** fetch, with "no answer" (offline, timed out, cut off) as status 0. The server may still have done the work. */
const request = (url: string, init?: RequestInit) => fetch(url, init).catch(noAnswer)
const noAnswer = (e: Error): never => { throw new ApiError(0, e.message) }

/** Asked when the session is gone mid-work: resolve true once the same user has signed in again. */
export function setReauthHandler(fn: () => Promise<boolean>) {
  onReauth = fn
}

/** Forget this tab's session (signed out here or in another tab). */
export function clearAccessToken() {
  accessToken = null
  userId = null
}

/** After a 401: a silent refresh first, then (one dialog for all waiting requests) the same account's password.
 *  null when the request can be sent again. Another account never gets the dialog: someone else is at this browser (#15).
 *  Throws when the server could not be asked, which ends nothing. */
async function recover(): Promise<SessionEnd | null> {
  if (await refreshSession()) return null
  if (otherAccount) return 'other-account'
  reauthing ??= onReauth().finally(() => { reauthing = null })
  return (await reauthing) ? null : 'refused'
}

function end(why: SessionEnd) {
  clearAccessToken()
  onSessionEnd(why)
}

async function parse<T>(res: Response): Promise<T> {
  if (res.ok) return (res.status === 204 ? undefined : await res.json().catch(noAnswer)) as T
  const body = await res.json().catch(() => ({}))
  const detail = typeof body.detail === 'string' ? body.detail : res.statusText
  throw new ApiError(res.status, detail, Number(res.headers.get('retry-after')) || undefined, codeOf(body))
}

function take(t: TokenOut): User {
  accessToken = t.access_token
  userId = t.user.id
  return t.user
}

/** One tab at a time: the tabs share the refresh cookie, and the server ends a session whose token comes in twice.
 *  The browser frees the lock when its tab closes. Without Web Locks (plain http, not localhost) tabs do not wait. */
const inTurn = <T,>(ask: () => Promise<T>): Promise<T> =>
  navigator.locks ? navigator.locks.request('pbl6-refresh', ask) : ask()

/** Uses the refresh cookie; one refresh at a time even if many requests hit 401 together.
 *  The server checks the session again when this tab's turn comes: signed out elsewhere means 401 here.
 *  null when the session is refused or now belongs to another account; throws when the server could not be asked, which ends nothing. */
export function refreshSession(): Promise<User | null> {
  refreshing ??= inTurn(() => request('/api/v1/auth/refresh', { method: 'POST', signal: AbortSignal.timeout(30_000) })
    .then((r) => (r.status === 401 ? null : parse<TokenOut>(r))))
    .then((t) => {
      otherAccount = !!t && !!userId && userId !== t.user.id
      return t && !otherAccount ? take(t) : null
    })
    .finally(() => { refreshing = null })
  return refreshing
}

async function send(path: string, init: RequestInit, retried = false): Promise<Response> {
  const headers = new Headers(init.headers)
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`)
  if (init.body && !(init.body instanceof FormData)) headers.set('Content-Type', 'application/json')
  const res = await request(`/api/v1${path}`, { ...init, headers })
  if (res.status === 401 && !retried && !path.startsWith('/auth/')) {
    const why = await recover()
    if (!why) return send(path, init, true)
    end(why)
  }
  return res
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  return parse<T>(await send(path, init))
}

/** A paged list: call it with ?limit=&offset=; the API sends the full count in X-Total-Count. */
export async function apiList<T>(path: string): Promise<{ items: T[]; total: number }> {
  const res = await send(path, {})
  const items = await parse<T[]>(res)
  return { items, total: Number(res.headers.get('X-Total-Count') ?? items.length) }
}

export async function login(username: string, password: string): Promise<User> {
  const res = await fetch('/api/v1/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  })
  return take(await parse<TokenOut>(res))
}

export async function changePassword(current_password: string, new_password: string): Promise<User> {
  return take(await api<TokenOut>('/auth/change-password', {
    method: 'POST',
    body: JSON.stringify({ current_password, new_password }),
  }))
}

export async function logout(): Promise<void> {
  await fetch('/api/v1/auth/logout', { method: 'POST' }).catch(() => undefined)
  clearAccessToken()
}

// ---------- M2 clinical types ----------

export type CaseStatus = 'draft' | 'ready' | 'queued' | 'running' | 'awaiting_review' | 'approved' | 'failed'

export interface Patient {
  id: string
  code: string
  full_name: string | null
  date_of_birth: string | null
  birth_year: number | null
  sex: 'M' | 'F' | 'O' | null
  phone: string | null
  email: string | null
  address: string | null
  emergency_name: string | null
  emergency_phone: string | null
  created_at: string
  deleted_at: string | null
  delete_reason: string | null
  has_account: boolean
  case_count: number
}

export interface CaseSummary {
  id: string
  patient_id: string
  patient_code: string
  study_date: string | null
  notes: string | null
  status: CaseStatus
  created_at: string
  updated_at: string
  deleted_at?: string | null
  delete_reason?: string | null
  /** Why the default model cannot run yet: 'missing:ADC', 'no_model', 'job_active', 'approved'. */
  run_blockers: string[]
}

/** One key per user action, sent as Idempotency-Key: a resent request (double click, retry) is answered with the first result.
 * getRandomValues, not randomUUID: the latter is missing on plain-http LAN addresses (phone testing). */
export function newRequestKey(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')
}

export interface Region { region: string | null; side: 'left' | 'right' | null; ml: number; share: number }

export interface MaskStats {
  pending?: boolean  // doctor edit waiting for the worker's recompute
  volume_ml: number
  lesion_count: number
  hemisphere: 'left' | 'right' | 'both' | 'none'
  left_ml: number
  right_ml: number
  focus_mm?: number[] | null  // centre of the largest lesion
  regions?: Region[]
  atlas_fit?: number
}

export interface MaskVersion {
  id: string
  version_no: number
  source: 'ai' | 'doctor'
  model_name: string | null
  stats: MaskStats
  note: string | null
  created_at: string
}

export interface Job {
  id: string
  kind: 'segment' | 'recompute'
  model_name: string
  state: 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled'
  stage: string | null
  error: string | null
  created_at: string
  started_at: string | null
  finished_at: string | null
}

export interface CaseDetail extends CaseSummary {
  volumes: { modality: 'dwi' | 'adc' | 'flair'; shape: number[]; spacing_mm: number[]; size_bytes: number; uploaded_at: string }[]
  jobs: Job[]
  masks: MaskVersion[]
  approval: { id: string; mask_version_id: string; approved_at: string; patient_note: string | null; show_functions: boolean; approved_by_name: string } | null
  inputs_locked: boolean
}

export interface ModelInfo {
  name: string
  label: string
  modalities: string[]
  required: string[]
  available: boolean
  is_default: boolean
  info: { metrics?: { source?: string; values?: Record<string, number> } | null; note?: Record<string, string> | null } | null
}

/** PUT one file as multipart with upload progress (fetch cannot report it); retries once after the session is recovered. */
export async function uploadFile<T>(path: string, file: File, onProgress: (fraction: number) => void): Promise<T> {
  const once = () => new Promise<{ status: number; body: unknown }>((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('PUT', `/api/v1${path}`)
    if (accessToken) xhr.setRequestHeader('Authorization', `Bearer ${accessToken}`)
    xhr.responseType = 'json'
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total) }
    xhr.onload = () => resolve({ status: xhr.status, body: xhr.response })
    xhr.onerror = () => reject(new TypeError('network'))
    const body = new FormData()
    body.append('file', file, file.name)
    xhr.send(body)
  })
  let res = await once()
  if (res.status === 401) {
    const why = await recover()
    if (!why) { onProgress(0); res = await once() } else end(why)
  }
  if (res.status >= 200 && res.status < 300) return res.body as T
  const detail = (res.body as { detail?: unknown } | null)?.detail
  throw new ApiError(res.status, typeof detail === 'string' ? detail : `HTTP ${res.status}`, undefined, codeOf(res.body))
}

/** GET with the bearer token, retrying once after a refresh (files cannot go through api(), which parses JSON). */
export async function fetchAuthed(path: string, signal?: AbortSignal): Promise<Response> {
  const go = () => request(`/api/v1${path}`, { signal, headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {} })
  let res = await go()
  if (res.status === 401) {
    const why = await recover()
    if (!why) res = await go()
    else end(why)
  }
  if (!res.ok) throw new ApiError(res.status, res.statusText)
  return res
}

/** Authenticated file download (the token is a header, so a plain <a href> cannot be used). */
export async function downloadFile(path: string, filename: string): Promise<void> {
  const url = URL.createObjectURL(await (await fetchAuthed(path)).blob())
  const a = Object.assign(document.createElement('a'), { href: url, download: filename })
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
