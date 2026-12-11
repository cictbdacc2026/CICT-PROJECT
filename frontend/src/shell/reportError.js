import { BACKEND_URL, quietFetch } from '../auth'

// Errors that a visitor's browser runs into are sent to the site's own server
// (POST /client-errors; backend/activity.py), where administrators see them on
// the System page: problems on phones and computers nobody here has tested.
// Nothing personal is sent: the message, where in the site's code it happened,
// and the page address without anything after ? or # (a reset link carries a
// secret there). The same error once per page, five at most per visit.

const RELEASE = typeof __BUILD__ !== 'undefined' ? __BUILD__ : ''
const sent = new Set()
let budget = 5

const strip = text => (text ? String(text).replace(/[?#][^\s):'"]*/g, '') : undefined)
const cut = (text, n) => (text ? String(text).slice(0, n) : undefined)

export function reportError(kind, error, extra = {}) {
  try {
    if (import.meta.env.DEV || typeof window === 'undefined') return
    const message = cut(error?.message || error || 'Unknown error', 1000)
    const key = `${kind}|${message}`
    if (budget <= 0 || sent.has(key)) return
    sent.add(key)
    budget -= 1
    const stack = [error?.stack, extra.componentStack].filter(Boolean).join('\n')
    quietFetch(`${BACKEND_URL}/client-errors`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind,
        message,
        source: cut(strip(extra.source), 600),
        stack: cut(strip(stack), 8000),
        page: cut(strip(window.location.origin + window.location.pathname), 600),
        release: cut(RELEASE, 40),
      }),
      keepalive: true,
    }).catch(() => {})
  } catch {
    // reporting must never cause an error of its own
  }
}

export function installErrorReporting() {
  if (typeof window === 'undefined' || window.__cictErrorReporting) return
  window.__cictErrorReporting = true
  window.addEventListener('error', e => {
    if (!e.error && !e.message) return
    reportError('error', e.error || e.message, { source: e.filename ? `${e.filename}:${e.lineno}:${e.colno}` : undefined })
  })
  window.addEventListener('unhandledrejection', e => {
    const reason = e.reason
    // a request the visitor or the page cancelled is not an error
    if (reason?.name === 'AbortError' || reason?.name === 'CanceledError') return
    reportError('rejection', reason)
  })
}
