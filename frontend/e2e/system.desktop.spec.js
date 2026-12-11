import { test, expect, api, json, ADMIN, READER } from './site.js'

// The administrators' System page, and the errors visitors' browsers send in.

const day = i => new Date(Date.UTC(2026, 10, 12 + i)).toISOString().slice(0, 10)
const STATUS = {
  version: '1.4.0', started_at: '2026-12-08T02:00:00+00:00', uptime_seconds: 3 * 86400 + 3600, python: '3.14.7', environment: 'production',
  models: { loaded: true, ready: true, threads: 8, cores: 16, waiting: 0, queue_limit: 6, readings_since_start: 40, failed_since_start: 0, typical_seconds: 16.2, slowest_seconds: 31 },
  services: { translation: true, email: false, error_tracking: false },
  storage: { database_bytes: 4.2e6, disk_free_bytes: 118e9, disk_total_bytes: 200e9 },
  backup: { at: new Date(Date.now() - 5 * 3600e3).toISOString(), accounts: 37, readings: 412 },
  counts: { accounts: 37, admins: 2, blocked: 1, two_step: 3, new_30d: 9, active_30d: 21, saved_readings: 412, open_reports: 2, browser_errors_7d: 4, cached_translations: 120 },
  usage_30d: Array.from({ length: 30 }, (_, i) => ({ day: day(i), read: i === 29 ? 0 : (i * 7) % 11, ai: (i * 3) % 5 })),
}
const ERRORS = [
  { id: 1, first_at: '2026-12-09T10:00:00+00:00', last_at: '2026-12-11T08:00:00+00:00', count: 3, kind: 'webgl', message: 'The 3D scene lost its graphics context (quality low, 1x)', source: null, stack: null, page: 'https://site.test/', browser: 'Safari 18, iPhone', release: '2026-12-10' },
  { id: 2, first_at: '2026-12-10T10:00:00+00:00', last_at: '2026-12-10T10:00:00+00:00', count: 1, kind: 'error', message: 'TypeError: x is undefined', source: 'https://site.test/assets/index.js:1:2', stack: 'TypeError: x is undefined\n    at f (https://site.test/assets/index.js:1:2)', page: 'https://site.test/', browser: 'Chrome 141, Android', release: '2026-12-10' },
]
const event = (id, action, extra = {}) => ({ id, at: new Date(Date.UTC(2026, 11, 11, 9, 0) - id * 60e3).toISOString(), action, actor_id: 900002, actor_name: 'Admin Test', target_id: null, target_name: null, detail: null, ...extra })

test.describe('the System page', () => {
  test.use({ user: ADMIN })

  test('services, use, the readings chart, browser errors and activity', async ({ page }) => {
    let cleared = false
    await page.route(api('admin/system'), r => json(r, 200, STATUS))
    await page.route(api('admin/client-errors'), r => {
      if (r.request().method() === 'DELETE') { cleared = true; return json(r, 200, { cleared: 2 }) }
      return json(r, 200, { errors: cleared ? [] : ERRORS })
    })
    await page.route(api('admin/activity'), r => {
      const before = new URL(r.request().url()).searchParams.get('before')
      if (before) return json(r, 200, { events: [event(200, 'server.started', { actor_id: null, actor_name: null, detail: '1.3.0' })] })
      return json(r, 200, { events: Array.from({ length: 100 }, (_, i) => i === 0
        ? event(1, 'user.blocked', { target_id: 5, target_name: 'Ravi' })
        : i === 1 ? event(2, 'account.deleted', { actor_id: null, actor_name: null, detail: 'by its owner' })
          : event(i + 1, 'admin.signed_in', { detail: 'password and code' })) })
    })

    await page.goto('/')
    await page.locator('.site-header--admin .site-nav').getByRole('button', { name: 'System' }).click()
    await expect(page.getByRole('heading', { name: 'System', level: 1 })).toBeVisible()

    const stats = page.locator('.adm-stat')
    await expect(stats.filter({ hasText: 'Reading models' })).toContainText('Ready')
    await expect(stats.filter({ hasText: 'Reading models' })).toContainText('About 16 s a reading · 8 cores')
    await expect(stats.filter({ hasText: 'Email' })).toContainText('Off')
    await expect(stats.filter({ hasText: 'Last backup' })).toContainText('5 hours ago')
    await expect(stats.filter({ hasText: 'Read, 30 days' }).locator('dd')).toHaveText(String(STATUS.usage_30d.reduce((a, d) => a + d.read, 0)))

    // the chart: one bar per day with readings, a tooltip on hover, and the same numbers as a table
    const bars = page.locator('.sys-chart svg path')
    await expect(bars).toHaveCount(STATUS.usage_30d.filter(d => d.read).length)
    const svg = page.locator('.sys-chart svg')
    const box = await svg.boundingBox()
    await page.mouse.move(box.x + box.width - 3, box.y + box.height / 2)
    await expect(page.locator('.sys-tip')).toContainText('0 read')
    await page.locator('.sys-table summary').click()
    await expect(page.locator('.sys-table tbody tr')).toHaveCount(30)

    // browser errors: opened for the details, then cleared after asking
    await expect(page.locator('.sys-errors li')).toHaveCount(2)
    await expect(page.locator('.sys-errors li').first()).toContainText('3 times')
    await page.locator('.sys-errors summary').nth(1).click()
    await expect(page.locator('.sys-stack')).toContainText('at f (')
    await page.getByRole('button', { name: 'Clear all' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Clear all' }).click()
    await expect(page.locator('.sys-errors')).toHaveCount(0)
    expect(cleared).toBe(true)

    // the activity, in sentences, with older events on request
    const events = page.locator('.sys-events li')
    await expect(events).toHaveCount(100)
    await expect(events.first()).toHaveText(/Admin Test blocked Ravi/)
    await expect(events.nth(1)).toHaveText(/An account was deleted by its owner/)
    await page.getByRole('button', { name: 'Show older' }).click()
    await expect(events).toHaveCount(101)
    await expect(events.last()).toHaveText(/The server started \(version 1\.3\.0\)/)
  })

  test('the models warming up, no backup yet, and in Tamil', async ({ page }) => {
    await page.route(api('admin/system'), r => json(r, 200, { ...STATUS, models: { ...STATUS.models, ready: false, typical_seconds: null }, backup: null }))
    await page.route(api('admin/client-errors'), r => json(r, 200, { errors: [] }))
    await page.route(api('admin/activity'), r => json(r, 200, { events: [] }))
    await page.goto('/')
    await page.locator('.site-header--admin .site-nav').getByRole('button', { name: 'System' }).click()
    await expect(page.locator('.adm-stat').filter({ hasText: 'Reading models' })).toContainText('Warming up')
    await expect(page.locator('.adm-stat.is-warn').filter({ hasText: 'Last backup' })).toContainText('None yet')
    await expect(page.locator('.adm-empty').filter({ hasText: 'No errors' })).toBeVisible()
  })
})

test.describe('browser errors', () => {
  test.use({ user: READER })

  test('an error in the page is sent once, without the address\'s query', async ({ page }) => {
    const sent = []
    await page.route(api('client-errors'), r => { sent.push(JSON.parse(r.request().postData())); return r.fulfill({ status: 204 }) })
    await page.goto('/?ref=secret-query-123#part')
    for (let i = 0; i < 3; i++) {
      await page.evaluate(() => setTimeout(() => { throw new Error('e2e-deliberate: boom') }))
    }
    await expect.poll(() => sent.length).toBe(1)
    await page.waitForTimeout(300)
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ kind: 'error', message: 'e2e-deliberate: boom', page: 'http://site.test/' })
    expect(JSON.stringify(sent[0])).not.toContain('secret-query-123')
    expect(sent[0].release).toMatch(/\S/)
  })
})
