import axios from 'axios'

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
const isAuthCall = url => isBackend(url) && /\/auth\/(login|register)$/.test(url)

if (typeof window !== 'undefined' && !window.__cictAuthTransport) {
  window.__cictAuthTransport = true
  const tunnelHeaders = { 'Bypass-Tunnel-Reminder': 'true', 'ngrok-skip-browser-warning': 'true' }

  const origFetch = window.fetch.bind(window)
  window.fetch = async (url, options = {}) => {
    const href = typeof url === 'string' ? url : url?.url
    const headers = { ...(options.headers || {}), ...tunnelHeaders }
    if (isBackend(href) && session?.token && !headers.Authorization) headers.Authorization = `Bearer ${session.token}`
    const res = await origFetch(url, { ...options, headers })
    if (res.status === 401 && isBackend(href) && !isAuthCall(href) && session) write(null)
    return res
  }

  Object.assign(axios.defaults.headers.common, tunnelHeaders)
  axios.interceptors.request.use(cfg => {
    if (isBackend(cfg.url) && session?.token) cfg.headers.Authorization = `Bearer ${session.token}`
    return cfg
  })
  axios.interceptors.response.use(r => r, err => {
    if (err?.response?.status === 401 && isBackend(err.config?.url) && !isAuthCall(err.config?.url) && session) write(null)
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
    throw new Error('The server cannot be reached. Check that the backend is running.')
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const d = data?.detail
    const msg = typeof d === 'string' ? d
      : Array.isArray(d) ? d.map(x => {
          const field = x?.loc?.[x.loc.length - 1]
          if (field === 'password') return 'The password needs at least 8 characters.'
          if (field === 'name') return 'Enter your name.'
          if (field === 'email') return 'Enter a valid email address.'
          return x?.msg
        }).filter(Boolean)[0]
      : null
    const e = new Error(msg || 'Something went wrong. Please try again.')
    e.status = res.status
    throw e
  }
  return data
}

export async function signIn(email, password) {
  const s = await call('/auth/login', { email, password })
  write(s)
  return s
}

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

export const saveReading = reading => call('/auth/readings', reading).catch(() => null)
// the signed-in visitor's own readings, newest first (the last 50)
export const listReadings = () => call('/auth/readings').then(d => d.readings || [])

// Access control (administrators only)
export const listUsers = () => call('/auth/users')
export const createUser = account => call('/auth/users', account)
export const updateUser = (id, change) => call(`/auth/users/${id}`, change, 'PATCH')
export const deleteUser = id => call(`/auth/users/${id}`, undefined, 'DELETE')
