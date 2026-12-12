import { test as base, expect } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// The built site, served to the browser straight from dist/ (no server), and
// stand-ins for the reading service. Nothing a test does leaves the machine.

const DIST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist')
const SITE = /^http:\/\/site\.test\//

// the calls the site makes to the reading service, wherever the build points it
export const api = name => new RegExp(`^https?://(?!site\\.test)[^/]+/${name}(\\?.*)?$`)

export const json = (route, status, body) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })

export const READER = { id: 900001, name: 'Meena Test', email: 'meena.test@example.com', role: 'user', two_factor: false }
export const ADMIN = { id: 900002, name: 'Admin Test', email: 'admin.test@example.com', role: 'admin', two_factor: false }

function serveDist(route) {
  const rel = decodeURIComponent(new URL(route.request().url()).pathname).replace(/^\/+/, '')
  let file = path.join(DIST, rel)
  if (!rel || !file.startsWith(DIST) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, 'index.html')
  return route.fulfill({ path: file })
}

export const test = base.extend({
  // who is signed in when the page opens (null: nobody), the site's language,
  // and which site a phone gets ('simple': the phone site kept as a backup,
  // as ?site=simple sets it; null: the site's own choice)
  user: [null, { option: true }],
  lang: ['en', { option: true }],
  site: [null, { option: true }],

  context: async ({ context, user, lang, site }, use) => {
    if (!fs.existsSync(path.join(DIST, 'index.html'))) throw new Error('Build the site first: npm run build')
    await context.route(/.*/, r => r.abort('blockedbyclient'))
    await context.route(SITE, serveDist)
    await context.addInitScript(([u, l, s]) => {
      localStorage.setItem('tirs-lang', l)
      if (s) localStorage.setItem('cict_site', s)
      if (u) localStorage.setItem('cict_session', JSON.stringify({ token: 'stand-in', user: u }))
      document.addEventListener('securitypolicyviolation', e => console.error(`CSP blocked ${e.violatedDirective} ${e.blockedURI}`))
    }, [user, lang, site])
    await context.route(api('health'), r => json(r, 200, { status: 'ok', model_loaded: true }))
    await context.route(api('auth/config'), r => json(r, 200, { password_reset: true }))
    await context.route(api('auth/me'), r => json(r, 200, { user }))
    await context.route(api('auth/readings'), r => r.request().method() === 'POST' ? json(r, 200, { id: 1 }) : json(r, 200, { readings: [] }))
    await use(context)
  },

  // the page, failing the test on any script error or console error it shows
  page: async ({ page }, use) => {
    const errors = []
    // (an error a test throws on purpose says "e2e-deliberate")
    page.on('pageerror', e => { if (!/e2e-deliberate/.test(e.message)) errors.push(e.message) })
    page.on('console', m => {
      if (m.type() === 'error' && !/status of (40[134]|429|503)|Failed to load resource|ERR_INTERNET_DISCONNECTED/.test(m.text())) errors.push(m.text())
    })
    await use(page)
    expect(errors, 'errors in the page').toEqual([])
  },
})

export { expect }

// The page is no wider than the screen.
export async function expectNoSidewaysScroll(page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
}

// A photo to read: drawn in the browser (no real inscription is kept in the repository).
export async function samplePhoto(page) {
  const b64 = await page.evaluate(() => {
    const c = Object.assign(document.createElement('canvas'), { width: 1200, height: 800 })
    const g = c.getContext('2d')
    g.fillStyle = '#9c8a70'; g.fillRect(0, 0, 1200, 800)
    g.fillStyle = '#3d3326'; g.font = '96px serif'
    ;['வடகரை', 'யரசுப', 'கைய'].forEach((w, i) => g.fillText(w, 120, 210 + i * 180))
    return c.toDataURL('image/jpeg', 0.85).split(',')[1]
  })
  return { name: 'stone.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(b64, 'base64') }
}

// A stand-in for Google's sign-in script (account/GoogleButton.jsx loads it from
// accounts.google.com when the server has a Google client ID): its button hands
// back a made-up ID token at once. The real script is never fetched.
export const GOOGLE_ID = 'stand-in.apps.googleusercontent.com'
export const GOOGLE_TOKEN = 'stand-in-google-id-token-0123456789'
export async function standInGoogle(page) {
  await page.route(api('auth/config'), r => json(r, 200, { password_reset: true, google_client_id: GOOGLE_ID }))
  await page.route('https://accounts.google.com/gsi/client', r => r.fulfill({
    contentType: 'text/javascript',
    body: `window.google = { accounts: { id: {
      initialize: function (o) { window.__gsi = o },
      renderButton: function (el, o) {
        var b = document.createElement('button')
        b.type = 'button'; b.className = 'stand-in-google'; b.dataset.text = o.text; b.dataset.locale = o.locale
        b.textContent = 'Google'
        b.onclick = function () { o.click_listener && o.click_listener(); window.__gsi.callback({ credential: ${JSON.stringify(GOOGLE_TOKEN)} }) }
        el.appendChild(b)
      },
    } } }`,
  }))
}

