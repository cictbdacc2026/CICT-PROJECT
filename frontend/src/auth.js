import axios from 'axios'
import { serverText } from './serverText'

// Sign-in state shared by the whole app. The session (token + user) is kept in
// localStorage so a reload keeps the visitor signed in until the token expires.

export const BACKEND_URL = import.meta.env.VITE_BACKEND_URL || 'http://localhost:8000'
const KEY = 'cict_session'

let session = read()
const listeners = new Set()

function read() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null')
    return s && s.token && s.user ? s : null
  } catch {
    return null
  }
}

function write(next) {
  session = next
  try {
    if (next) localStorage.setItem(KEY, JSON.stringify(next))
    else localStorage.removeItem(KEY)
  } catch { /* private mode: the session lasts for this tab only */ }
  listeners.forEach(fn => fn(session))
}

export const getSession = () => session
export const onSessionChange = fn => { listeners.add(fn); return () => listeners.delete(fn) }
export const signOut = () => write(null)

// Every request to the backend carries the token; a 401 from it ends the session.
const isBackend = url => typeof url === 'string' && url.startsWith(BACKEND_URL)
// calls made before there is a session: their 401 is a wrong password or code, not an ended session
const isAuthCall = url => isBackend(url) && /\/auth\/(login|login\/2fa|google|register|forgot|reset|reset\/check|config)$/.test(url)

// The connection banner (ConnectionBanner.jsx) listens for these: the backend
// did not answer at all (not an error reply: no reply), or answered again.
const say = (name, detail) => { try { window.dispatchEvent(new CustomEvent(name, { detail })) } catch { /* old browser */ } }
export const SERVER_DOWN = 'cict:server-down'
export const SERVER_UP = 'cict:server-up'

// The browser's own fetch, for calls that must not touch the session or the
// connection banner (shell/reportError.js sends errors with it).
export let quietFetch = (...args) => fetch(...args)

if (typeof window !== 'undefined' && !window.__cictAuthTransport) {
  window.__cictAuthTransport = true
  const tunnelHeaders = { 'Bypass-Tunnel-Reminder': 'true', 'ngrok-skip-browser-warning': 'true' }

  const origFetch = window.fetch.bind(window)
  quietFetch = origFetch
  window.fetch = async (url, options = {}) => {
    const href = typeof url === 'string' ? url : url?.url
    const headers = { ...(options.headers || {}), ...tunnelHeaders }
    if (isBackend(href) && session?.token && !headers.Authorization) headers.Authorization = `Bearer ${session.token}`
    let res
    try {
      res = await origFetch(url, { ...options, headers })
    } catch (err) {
      if (isBackend(href) && err?.name !== 'AbortError') say(SERVER_DOWN)
      throw err
    }
    if (isBackend(href)) say(SERVER_UP)
    if (res.status === 401 && isBackend(href) && !isAuthCall(href) && session) write(null)
    return res
  }

  Object.assign(axios.defaults.headers.common, tunnelHeaders)
  axios.interceptors.request.use(cfg => {
    if (isBackend(cfg.url) && session?.token) cfg.headers.Authorization = `Bearer ${session.token}`
    return cfg
  })
  axios.interceptors.response.use(r => {
    if (isBackend(r.config?.url)) say(SERVER_UP)
    return r
  }, err => {
    const url = err?.config?.url
    if (isBackend(url) && !err.response && !axios.isCancel(err) && err.code !== 'ECONNABORTED') say(SERVER_DOWN)
    if (err?.response?.status === 401 && isBackend(url) && !isAuthCall(url) && session) write(null)
    return Promise.reject(err)
  })
}

async function call(path, body, method = body ? 'POST' : 'GET') {
  let res
  try {
    res = await fetch(`${BACKEND_URL}${path}`, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw failure('The reading service cannot be reached. Check the connection and try again.', 0)
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const d = data?.detail
    const msg = typeof d === 'string' ? d
      : Array.isArray(d) ? d.map(x => {
          const field = x?.loc?.[x.loc.length - 1]
          if (field === 'password' || field === 'new_password') return 'The password needs at least 8 characters.'
          if (field === 'code') return 'Enter the 6-digit code.'
          if (field === 'message') return 'Say what looks wrong.'
          if (field === 'name') return 'Enter your name.'
          if (field === 'email') return 'Enter a valid email address.'
          return x?.msg
        }).filter(Boolean)[0]
      : null
    const e = failure(msg || 'Something went wrong. Please try again.', res.status)
    e.limit = res.headers.get('X-Limit') || null
    throw e
  }
  return data
}

// An error to show: its message in the site's language (serverText.js), the server's
// English kept as e.en for code that needs to tell one message from another.
function failure(en, status) {
  const e = new Error(serverText(en))
  e.en = en
  e.status = status
  return e
}

// With two-step sign-in on, a right password gives { mfa_required, mfa_token }
// instead of a session: the code then goes to signInCode.
export async function signIn(email, password) {
  const s = await call('/auth/login', { email, password })
  if (s.mfa_required) return s
  write(s)
  return s
}

// With Google: the ID token Google's button gave (account/GoogleButton.jsx).
// The first time it makes the account. Two-step sign-in still asks for its code.
export async function signInGoogle(credential) {
  const s = await call('/auth/google', { credential })
  if (s.mfa_required) return s
  write(s)
  return s
}

export async function signInCode(mfaToken, code) {
  const s = await call('/auth/login/2fa', { mfa_token: mfaToken, code: code.trim() })
  write(s)
  return s
}

// What this server offers at sign-in ({ password_reset, google_client_id }), asked once per visit.
let config = null
export const getAuthConfig = () => {
  config ||= call('/auth/config').catch(() => { config = null; return { password_reset: false, google_client_id: null } })
  return config
}
export const forgotPassword = email => call('/auth/forgot', { email })
export const checkResetLink = token => call('/auth/reset/check', { token }).then(d => !!d.valid)
export const resetPassword = (token, newPassword) => call('/auth/reset', { token, new_password: newPassword })

export async function register(name, email, password) {
  const s = await call('/auth/register', { name, email, password })
  write(s)
  return s
}

// Confirms a stored session with the server; clears it if the token is no longer valid.
export async function refreshSession() {
  if (!session) return null
  try {
    const { user } = await call('/auth/me')
    write({ ...session, user })
    return session
  } catch (e) {
    // only a rejected token ends the session; an unreachable server does not
    if (e.status === 401) { write(null); return null }
    return session
  }
}

// The signed-in visitor's own account. A serious change is confirmed with the
// password, or, for an account made with Google (user.has_password false),
// with a fresh Google ID token instead.
const confirmWith = (password, google) => (google ? { google_credential: google } : { password: password || undefined })
export async function changePassword(currentPassword, newPassword, google) {
  const s = await call('/auth/password', google
    ? { google_credential: google, new_password: newPassword }
    : { current_password: currentPassword, new_password: newPassword })
  write(s) // a new session: the old one, and every other device's, has ended
  return s
}
export async function signOutEverywhere() {
  await call('/auth/logout-all', {})
  write(null)
}
export async function deleteAccount(password, google) {
  await call('/auth/me/delete', confirmWith(password, google))
  write(null)
}
export const exportMyData = () => call('/auth/readings/export')
export const twoStepSetup = () => call('/auth/2fa/setup', {})
export async function twoStepEnable(code) {
  const d = await call('/auth/2fa/enable', { code: code.trim() })
  if (session) write({ ...session, user: { ...session.user, two_factor: true } })
  return d
}
export async function twoStepDisable(password, code, google) {
  const d = await call('/auth/2fa/disable', { ...confirmWith(password, google), code: code.trim() })
  if (session) write({ ...session, user: { ...session.user, two_factor: false } })
  return d
}

export const saveReading = reading => call('/auth/readings', reading).catch(() => null)
// the signed-in visitor's own readings, newest first (the last 50)
export const listReadings = () => call('/auth/readings').then(d => d.readings || [])
// a page of readings, newest first: q finds them by title, place, notes or text;
// before (a reading's id) gives the ones older than it. { readings, more }
export function findReadings({ q = '', before = null, limit = 50 } = {}) {
  const p = new URLSearchParams({ limit: String(limit) })
  if (q.trim()) p.set('q', q.trim())
  if (before) p.set('before', String(before))
  return call(`/auth/readings?${p}`).then(d => ({ readings: d.readings || [], more: !!d.more }))
}
// name a reading, say where it is, keep notes (only the fields given change)
export const changeReading = (id, fields) => call(`/auth/readings/${id}`, fields, 'PATCH')

// The small copy of a photo kept with a reading. An <img> cannot send the
// session's token, so it is fetched and shown from memory (an object URL),
// once per reading while the page is open, and let go at sign-out.
const photos = new Map()
export function readingPhoto(id) {
  if (!photos.has(id)) {
    const p = fetch(`${BACKEND_URL}/auth/readings/${id}/photo`)
      .then(r => { if (!r.ok) throw failure('No photo is kept with this reading.', r.status); return r.blob() })
      .then(b => URL.createObjectURL(b))
    p.catch(() => photos.delete(id))
    photos.set(id, p)
  }
  return photos.get(id)
}
function letPhotoGo(id) {
  const p = photos.get(id)
  photos.delete(id)
  p?.then(u => URL.revokeObjectURL(u), () => {})
}
export const forgetReadingPhoto = id => call(`/auth/readings/${id}/photo`, undefined, 'DELETE').then(d => { letPhotoGo(id); return d })
onSessionChange(s => { if (!s) [...photos.keys()].forEach(letPhotoGo) })

// Readings that carry on on the server (backend/jobs.py): the photo is sent
// once, and the page asks how far the reading has got.
export async function startReadingJob(form) {
  const { data } = await axios.post(`${BACKEND_URL}/reading-jobs`, form, { timeout: 180000 })
  return data
}
export const readingJob = id => call(`/reading-jobs/${encodeURIComponent(id)}`)
export const stopReadingJob = id => call(`/reading-jobs/${encodeURIComponent(id)}`, undefined, 'DELETE').catch(() => null)
// removes one of them for good (the server refuses anyone else's)
export const deleteReading = id => call(`/auth/readings/${id}`, undefined, 'DELETE')

// Access control (administrators only)
export const listUsers = () => call('/auth/users')
export const createUser = account => call('/auth/users', account)
export const updateUser = (id, change) => call(`/auth/users/${id}`, change, 'PATCH')
export const deleteUser = id => call(`/auth/users/${id}`, undefined, 'DELETE')

// "This reading is wrong": visitors send, administrators review
export const sendReport = report => call('/reports', report)
export const listReports = (status = 'open') => call(`/reports?status=${encodeURIComponent(status)}`)
export const updateReport = (id, change) => call(`/reports/${id}`, change, 'PATCH')

// The administrators' System page
export const systemStatus = () => call('/admin/system')
export const listActivity = before => call(`/admin/activity?limit=100${before ? `&before=${before}` : ''}`)
export const listBrowserErrors = () => call('/admin/client-errors')
export const clearBrowserErrors = () => call('/admin/client-errors', undefined, 'DELETE')
