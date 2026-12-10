import { StrictMode, Suspense, lazy, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
// auth.js also installs the request transport: every backend call carries the token
import { getSession, onSessionChange } from './auth'
import { usePhoneSite } from './siteKind'

// Two sites in one address, each in files of its own, so a phone never
// downloads the 3D temple and a computer never downloads the phone site
// (siteKind.js decides which). An administrator gets the temple site's tools
// on any device; signing out takes a phone back to the phone site.
const TempleSite = lazy(() => import('./App.jsx'))
const SimpleSite = lazy(() => import('./mobile/MobileApp.jsx'))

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
  const [admin, setAdmin] = useState(() => getSession()?.user?.role === 'admin')
  useEffect(() => onSessionChange(s => setAdmin(s?.user?.role === 'admin')), [])
  const simple = usePhoneSite() && !admin
  useEffect(() => {
    const html = document.documentElement
    html.classList.toggle('is-simple-site', simple)
    if (simple) html.classList.remove('boot-sky') // index.html's early sky, for the temple site
  }, [simple])
  return (
    <Suspense fallback={null}>
      {simple ? <SimpleSite /> : <TempleSite />}
    </Suspense>
  )
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <Root />
  </StrictMode>,
)
