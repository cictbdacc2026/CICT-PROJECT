import { StrictMode, Suspense, lazy, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
// auth.js also installs the request transport: every backend call carries the token
import { getSession, onSessionChange } from './auth'
import { usePhoneSite } from './siteKind'
import ErrorBoundary from './shell/ErrorScreen'
import { installErrorReporting } from './shell/reportError'
import ConnectionBanner from './shell/ConnectionBanner'

// Two sites in one address, each in files of its own, so a phone never
// downloads the 3D temple and a computer never downloads the phone site
// (siteKind.js decides which). An administrator gets the temple site's tools
// on any device; signing out takes a phone back to the phone site.
installErrorReporting()

const TempleSite = lazy(() => import('./App.jsx'))
const SimpleSite = lazy(() => import('./mobile/MobileApp.jsx'))
const ResetPassword = lazy(() => import('./shell/ResetPassword.jsx'))

// A password-reset email links to …/?reset=<token>. The token is taken out of
// the address at once (it should not stay in the history or reach any other
// page) and kept here until the new password is set.
const RESET_TOKEN = (() => {
  try {
    const url = new URL(window.location.href)
    const token = url.searchParams.get('reset')
    if (!token) return null
    url.searchParams.delete('reset')
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash)
    return token
  } catch { return null }
})()

// Remove any service worker an earlier app left on this address (it served
// pages from its cache), clear its caches, and reload once from the network.
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations().then(async regs => {
    if (!regs.length) return
    await Promise.all(regs.map(r => r.unregister()))
    if (window.caches) await Promise.all((await caches.keys()).map(k => caches.delete(k)))
    if (navigator.serviceWorker.controller && !sessionStorage.getItem('sw-removed')) {
      sessionStorage.setItem('sw-removed', '1')
      location.reload()
    }
  }).catch(() => {})
}

function Root() {
  const [resetting, setResetting] = useState(!!RESET_TOKEN)
  const [admin, setAdmin] = useState(() => getSession()?.user?.role === 'admin')
  useEffect(() => onSessionChange(s => setAdmin(s?.user?.role === 'admin')), [])
  const simple = usePhoneSite() && !admin
  useEffect(() => {
    const html = document.documentElement
    html.classList.toggle('is-simple-site', simple)
    if (simple) html.classList.remove('boot-sky') // index.html's early sky, for the temple site
  }, [simple])
  return (
    <>
      <ConnectionBanner />
      <Suspense fallback={null}>
        {resetting
          ? <ResetPassword token={RESET_TOKEN} onDone={() => setResetting(false)} />
          : simple ? <SimpleSite /> : <TempleSite />}
      </Suspense>
    </>
  )
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary>
      <Root />
    </ErrorBoundary>
  </StrictMode>,
)
