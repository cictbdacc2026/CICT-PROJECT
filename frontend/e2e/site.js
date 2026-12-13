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

// A photo with three lines, read and translated by a stand-in reading job
// (backend/jobs.py): the job is queued, then reading, then done and saved as
// reading 41. Returns what the page sent (the photo's form, its details).
export const MEANING = {
  ai_refined_sentence: 'வடகரை யரசு', modern_tamil_sentence: 'வடகரையில் அரசு', english_translation: 'The king, on the northern bank.',
  tamil_meaning: 'வடக்குக் கரையில் அரசனின் ஆட்சி இருந்தது.', plain_english: 'The king ruled on the northern bank.',
  ai_meaning: 'ஓர் இடத்தையும் அரசனையும் குறிக்கும் சிறு வரி.', english_meaning: 'A short line naming a place and the king.', line_breakdown: [],
}
export const JOB_DONE = {
  id: 'job-1', stage: 'done', filename: 'stone.jpg', choice: 'lines', labels: [2], reading_id: 41, has_photo: false,
  result: { raw: 'வ ட க ரை ய ர சு', lines: [{ line: 1, text: 'வடகரையரசு' }], alternatives: [], refined: MEANING, refine_error: null },
}
export async function standInReading(page, { done = JOB_DONE } = {}) {
  const sent = { form: null, polls: 0, stopped: false, changes: [] }
  // three level lines, in the shape /detect-lines gives
  const line = (id, y) => ({ id, a: 0, b: y, x0: 80, x1: 1080, up: 55, down: 55, boxes: 8, pts: [[80, y - 55], [1080, y - 55], [1080, y + 55], [80, y + 55]] })
  await page.route(api('detect-lines'), r => json(r, 200, { width: 1200, height: 800, lines: [line(1, 175), line(2, 355), line(3, 535)] }))
  await page.route(api('reading-jobs'), r => {
    sent.form = r.request().postDataBuffer()?.toString('latin1') || ''
    return json(r, 200, { id: 'job-1', stage: 'queued', ahead: 1, filename: 'stone.jpg', choice: 'lines', labels: [2] })
  })
  await page.route(api('reading-jobs/job-1'), r => {
    if (r.request().method() === 'DELETE') { sent.stopped = true; return json(r, 200, { id: 'job-1', stage: 'cancelled' }) }
    sent.polls++
    return json(r, 200, sent.polls < 2 ? { id: 'job-1', stage: 'reading', filename: 'stone.jpg', choice: 'lines', labels: [2] } : done)
  })
  await page.route(api('auth/readings/41'), r => {
    const change = JSON.parse(r.request().postData() || '{}')
    sent.changes.push(change)
    return json(r, 200, { id: 41, created_at: '2026-12-13T10:00:00+00:00', filename: 'stone.jpg', reading: 'வடகரை யரசு', title: null, place: null, notes: null, has_photo: false, ...change })
  })
  return sent
}

// Stand-ins for what the page can do with a reading outside itself: the
// clipboard, the share sheet and the print dialog. What they were given is
// kept on window (__copied, __shared, __printed: the reading sheet's text).
export async function standInDevice(page, { share = true } = {}) {
  await page.addInitScript(withShare => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: t => { window.__copied = t; return Promise.resolve() } } })
    if (withShare) navigator.share = d => { window.__shared = d; return Promise.resolve() }
    else delete Navigator.prototype.share
    window.print = () => {
      const sheet = document.querySelector('.rs-print')
      window.__printed = sheet ? sheet.innerText : ''
      window.__printedPhoto = !!sheet?.querySelector('.rs-photo img')
    }
  }, share)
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

