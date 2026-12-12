import { test, expect, api, json, READER, ADMIN, GOOGLE_TOKEN, standInGoogle } from './site.js'

// The temple site (computers and tablets): the account panel, two-step sign-in,
// the reports page, the sign-in steps and the set-a-new-password page.

test.describe('a reader\'s account panel', () => {
  test.use({ user: READER })

  test('a wheel over the panel never moves the walk behind it', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 420 }) // short enough for the panel to scroll
    await page.goto('/')
    await page.locator('.account-me').click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    const box = await dialog.boundingBox()
    await page.mouse.move(box.x + box.width / 2, Math.min(box.y + 120, 360))
    for (let i = 0; i < 5; i++) await page.mouse.wheel(0, 120)
    await expect.poll(() => page.locator('.acct-layer').evaluate(e => e.scrollTop)).toBeGreaterThan(0)
    expect(await page.evaluate(() => scrollY)).toBe(0)
  })

  test('change the password, download, delete the account', async ({ page }) => {
    let deleted = false
    await page.route(api('auth/password'), r => JSON.parse(r.request().postData()).current_password === 'right-password'
      ? json(r, 200, { token: 'stand-in-2', user: READER })
      : json(r, 403, { detail: 'The password is not right, so the password was not changed.' }))
    await page.route(api('auth/readings/export'), r => json(r, 200, {
      exported_at: '2026-12-11T10:00:00+00:00', account: { name: READER.name, email: READER.email, role: 'user', created_at: '2026-11-01T10:00:00+00:00' },
      readings: [{ id: 1, created_at: '2026-12-01T10:00:00+00:00', filename: 'stone.jpg', reading: 'கோஇராசகேசரி', modern_tamil: 'கோ இராசகேசரி', english: 'King Rajakesari' }], reports: [],
    }))
    await page.route(api('auth/me/delete'), r => {
      if (JSON.parse(r.request().postData()).password !== 'right-password') return json(r, 403, { detail: 'The password is not right, so the account was not deleted.' })
      deleted = true
      return json(r, 200, { deleted: true })
    })

    await page.goto('/')
    await page.locator('.account-me').click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()

    // the password: a wrong present password is refused, a right one changes it
    const fields = dialog.locator('.acct-panel input')
    await fields.nth(0).fill('wrong-one')
    await fields.nth(1).fill('a-new-password-26')
    await dialog.locator('.acct-panel button[type=submit]').click()
    await expect(dialog.locator('.acct-error')).toContainText('not right')
    await fields.nth(0).fill('right-password')
    await dialog.locator('.acct-panel button[type=submit]').click()
    await expect(dialog.locator('.acct-ok')).toBeVisible()
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('cict_session')).token)).toBe('stand-in-2')

    // the data: a text file with the readings
    await dialog.locator('.acct-nav').getByRole('button', { name: 'Your data' }).click()
    const [download] = await Promise.all([page.waitForEvent('download'), dialog.locator('.acct-panel .wsp-btn--primary').click()])
    expect(download.suggestedFilename()).toMatch(/\.txt$/)

    // Tab stays inside the panel
    for (let i = 0; i < 20; i++) await page.keyboard.press('Tab')
    expect(await page.evaluate(() => !!document.activeElement?.closest('.acct-dialog'))).toBe(true)

    // delete: the wrong password keeps the account, the right one deletes it and signs out
    await dialog.locator('.acct-nav button').last().click()
    await dialog.getByRole('button', { name: 'Delete my account' }).click()
    const confirm = dialog.locator('.acct-panel input[type=password]')
    await expect(confirm).toBeFocused() // the form opens on its one field
    await confirm.fill('nope')
    await dialog.locator('.acct-panel button[type=submit]').click()
    await expect(dialog.locator('.acct-error')).toContainText('not right')
    expect(deleted).toBe(false)
    await dialog.locator('.acct-panel input').fill('right-password')
    await dialog.locator('.acct-panel button[type=submit]').click()
    await expect(page.locator('.sky-gate-form')).toBeVisible()
    expect(deleted).toBe(true)
    expect(await page.evaluate(() => localStorage.getItem('cict_session'))).toBeNull()
  })

  test.describe('made with Google, no password yet', () => {
    test.use({ user: { ...READER, has_password: false, google: true } })
    test('sets a first password, confirmed with Google', async ({ page }) => {
      let sent = null
      await standInGoogle(page)
      await page.route(api('auth/password'), r => {
        sent = JSON.parse(r.request().postData())
        return json(r, 200, { token: 'stand-in-p', user: { ...READER, has_password: true, google: true } })
      })
      await page.goto('/')
      await page.locator('.account-me').click()
      const panel = page.getByRole('dialog').locator('.acct-panel')
      await expect(panel.locator('input[type=password]')).toHaveCount(1) // no "present password"
      await panel.locator('input[type=password]').fill('a-first-password-26')
      await panel.locator('button[type=submit]').click()
      await expect(panel.locator('.acct-error')).toContainText('Confirm with Google first')
      expect(sent).toBeNull()
      await panel.locator('.stand-in-google').click()
      await expect(panel.locator('.acct-ok', { hasText: 'Confirmed with Google' })).toBeVisible()
      await panel.locator('button[type=submit]').click()
      await expect(panel.locator('.acct-ok', { hasText: 'sign in with it, or with Google' })).toBeVisible()
      expect(sent).toEqual({ google_credential: GOOGLE_TOKEN, new_password: 'a-first-password-26' })
    })
  })

  test.describe('in Tamil', () => {
    test.use({ lang: 'ta' })
    test('the server\'s refusal is shown in Tamil', async ({ page }) => {
      await page.route(api('auth/password'), r => json(r, 403, { detail: 'The password is not right, so the password was not changed.' }))
      await page.goto('/')
      await page.locator('.account-me').click()
      const fields = page.locator('.acct-panel input')
      await fields.nth(0).fill('wrong-one')
      await fields.nth(1).fill('a-new-password-26')
      await page.locator('.acct-panel button[type=submit]').click()
      await expect(page.locator('.acct-error')).toHaveText('கடவுச்சொல் சரியில்லை, எனவே கடவுச்சொல் மாற்றப்படவில்லை.')
    })
  })
})

test.describe('an administrator', () => {
  test.use({ user: ADMIN })

  test('turns on two-step sign-in and gets recovery codes', async ({ page }) => {
    await page.route(api('auth/users'), r => json(r, 200, { users: [] }))
    // a stand-in QR: any SVG does
    const qr = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 21 21"><rect width="7" height="7"/><rect x="14" width="7" height="7"/><rect y="14" width="7" height="7"/></svg>'
    await page.route(api('auth/2fa/setup'), r => json(r, 200, { secret: 'JBSWY3DPEHPK3PXP', otpauth_uri: 'otpauth://totp/Test:admin.test%40example.com?secret=JBSWY3DPEHPK3PXP&issuer=Test', qr_svg: qr }))
    await page.route(api('auth/2fa/enable'), r => JSON.parse(r.request().postData()).code === '123456'
      ? json(r, 200, { enabled: true, recovery_codes: Array.from({ length: 10 }, (_, i) => `abcd${i}-efgh${i}`) })
      : json(r, 422, { detail: 'That code is not right. Check the phone’s clock and try the newest code.' }))

    await page.goto('/')
    await page.locator('.site-header--admin .account-me').click()
    await page.getByRole('dialog').locator('.acct-nav').getByRole('button', { name: 'Two-step sign-in' }).click()
    await page.locator('.acct-panel .wsp-btn--primary').click()
    await expect(page.locator('.acct-qr')).toBeVisible()
    await page.locator('.acct-panel input').fill('000000')
    await page.locator('.acct-panel button[type=submit]').click()
    await expect(page.locator('.acct-error')).toContainText('not right')
    await page.locator('.acct-panel input').fill('123456')
    await page.locator('.acct-panel button[type=submit]').click()
    await expect(page.locator('.acct-codes li')).toHaveCount(10)
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('cict_session')).user.two_factor)).toBe(true)
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.locator('.site-header--admin .account-me')).toBeFocused()
  })

  test('resolves a reader\'s report', async ({ page }) => {
    let reports = [
      { id: 1, created_at: '2026-12-10T09:30:00+00:00', kind: 'letters', message: 'In line 2 the third letter is ண, not ன.', filename: 'wall.jpg', reading: 'கோஇராசகேசரி', modern_tamil: null, english: null, status: 'open', admin_note: null, resolved_at: null, user_name: 'Meena', user_email: 'meena@example.com', resolved_by_name: null },
      { id: 2, created_at: '2026-12-09T15:10:00+00:00', kind: 'translation', message: 'This is a sale of land, not a grant.', filename: null, reading: 'ஊரோம் விற்றுக்குடுத்த', modern_tamil: null, english: 'We of the village granted', status: 'open', admin_note: null, resolved_at: null, user_name: 'Ravi', user_email: 'ravi@example.com', resolved_by_name: null },
    ]
    let patch = null
    await page.route(api('reports'), r => json(r, 200, { reports: reports.filter(x => x.status === 'open'), counts: { open: reports.filter(x => x.status === 'open').length, resolved: 0, dismissed: 0 } }))
    await page.route(/\/reports\/\d+$/, r => {
      patch = JSON.parse(r.request().postData())
      const id = Number(r.request().url().match(/(\d+)$/)[1])
      reports = reports.map(x => x.id === id ? { ...x, ...patch } : x)
      return json(r, 200, { report: reports.find(x => x.id === id) })
    })
    await page.goto('/')
    await page.locator('.site-header--admin .site-nav').getByRole('button', { name: 'Reports' }).click()
    await expect(page.locator('.rep')).toHaveCount(2)
    const first = page.locator('.rep').first()
    await first.locator('textarea').fill('Corrected in the memory.')
    await first.locator('.wsp-btn--primary').click()
    await expect(page.locator('.rep')).toHaveCount(1)
    expect(patch).toEqual({ status: 'resolved', admin_note: 'Corrected in the memory.' })
  })
})

test.describe('signing in', () => {
  test('forgotten password, then the authenticator code', async ({ page }) => {
    let forgot = null
    await page.route(api('auth/forgot'), r => { forgot = JSON.parse(r.request().postData()); return json(r, 200, { ok: true }) })
    await page.route(api('auth/login'), r => json(r, 200, { mfa_required: true, mfa_token: 'half-way' }))
    await page.route(api('auth/login/2fa'), r => JSON.parse(r.request().postData()).code === '654321'
      ? json(r, 200, { token: 'stand-in-3', user: { ...READER, two_factor: true } })
      : json(r, 401, { detail: 'That code is not right. Try the newest code in the app.' }))

    await page.goto('/')
    await expect(page.locator('.sky-gate-form')).toBeVisible()
    await page.mouse.click(5, 300) // the first touch frees the fields
    await page.locator('.sky-forgot').click()
    await page.locator('.sky-gate-form input').fill('someone@example.com')
    await page.locator('.sky-gate-form button[type=submit]').click()
    await expect(page.locator('.sky-sent')).toBeVisible()
    expect(forgot).toEqual({ email: 'someone@example.com' })

    await page.locator('.sky-link', { hasText: 'Back' }).click()
    await page.locator('.sky-gate-form input[type=email]').fill('code.test@example.com')
    await page.locator('.sky-gate-form input[type=password]').fill('any-password')
    await page.locator('.sky-gate-form button[type=submit]').click()
    const code = page.locator('.sky-gate-form input[autocomplete=one-time-code]')
    await expect(code).toBeFocused()
    await code.fill('111111')
    await code.press('Enter')
    await expect(page.locator('.sky-error')).toContainText('not right')
    expect(await page.evaluate(() => localStorage.getItem('cict_session'))).toBeNull()
    await code.fill('654321')
    await code.press('Enter')
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('cict_session') || 'null')?.token)).toBe('stand-in-3')
  })

  test('with Google: the button, then the two-step code', async ({ page }) => {
    let sent = null
    await standInGoogle(page)
    await page.route(api('auth/google'), r => { sent = JSON.parse(r.request().postData()); return json(r, 200, { mfa_required: true, mfa_token: 'half-way' }) })
    await page.route(api('auth/login/2fa'), r => json(r, 200, { token: 'stand-in-g', user: { ...READER, two_factor: true, google: true } }))

    await page.goto('/')
    await expect(page.locator('.sky-gate-form')).toBeVisible()
    const button = page.locator('.sky-google .stand-in-google')
    await expect(button).toHaveAttribute('data-text', 'signin_with')
    await expect(page.locator('.sky-or')).toBeVisible()
    await expect(page.locator('.sky-consent a')).toHaveCount(2) // a first Google sign-in makes the account
    await page.locator('.sky-tabs button').nth(1).click()
    await expect(button).toHaveAttribute('data-text', 'signup_with')
    await page.locator('.sky-tabs button').nth(0).click()

    await button.click()
    expect(sent).toEqual({ credential: GOOGLE_TOKEN })
    const code = page.locator('.sky-gate-form input[autocomplete=one-time-code]')
    await expect(code).toBeVisible()
    await code.fill('654321')
    await code.press('Enter')
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('cict_session') || 'null')?.token)).toBe('stand-in-g')
  })

  test('without a Google client ID there is no Google button, and nothing is fetched from Google', async ({ page }) => {
    const fromGoogle = []
    page.on('request', r => { if (r.url().includes('accounts.google.com')) fromGoogle.push(r.url()) })
    await page.goto('/')
    await expect(page.locator('.sky-gate-form')).toBeVisible()
    await page.waitForTimeout(500)
    await expect(page.locator('.sky-google, .sky-or')).toHaveCount(0)
    expect(fromGoogle).toEqual([])
  })

  test('on a short screen the sign-in pane scrolls to Enter, the page stays on the sky', async ({ page }) => {
    await page.setViewportSize({ width: 860, height: 360 }) // a phone held sideways
    await page.goto('/')
    await expect(page.locator('.sky-gate-form')).toBeVisible()
    const box = await page.locator('.sky-gate-form').boundingBox()
    await page.mouse.move(box.x + box.width / 2, 200)
    for (let i = 0; i < 5; i++) await page.mouse.wheel(0, 120)
    await expect.poll(() => page.locator('.tj-sticky--hero.has-gate').evaluate(e => e.scrollTop)).toBeGreaterThan(100)
    await expect.poll(async () => { const b = await page.locator('.sky-enter').boundingBox(); return b.y + b.height }).toBeLessThanOrEqual(360)
    expect(await page.evaluate(() => scrollY)).toBe(0)
  })

  test('registration links the privacy notice and the terms', async ({ page }) => {
    await page.goto('/')
    await expect(page.locator('.sky-gate-form')).toBeVisible()
    await page.mouse.click(5, 300)
    await page.locator('.sky-tabs button').nth(1).click()
    await expect(page.locator('.sky-consent a')).toHaveCount(2)
  })
})

test('a password reset link: a new password, then sign in', async ({ page }) => {
  let reset = null
  await page.route(api('auth/reset/check'), r => json(r, 200, { valid: true }))
  await page.route(api('auth/reset'), r => { reset = JSON.parse(r.request().postData()); return json(r, 200, { ok: true }) })
  await page.goto('/?reset=stand-in-token-abcdefghijklmnop')
  await expect(page.locator('.shell-card form')).toBeVisible()
  expect(page.url()).not.toContain('reset=') // the token leaves the address bar at once
  await page.locator('.shell-pw input').fill('short')
  await page.locator('.shell-card button[type=submit]').click()
  await expect(page.locator('.shell-error')).toBeVisible()
  // the field stays inside its card
  const card = await page.locator('.shell-card').boundingBox()
  const input = await page.locator('.shell-pw input').boundingBox()
  expect(input.x + input.width).toBeLessThanOrEqual(card.x + card.width)
  await page.locator('.shell-pw input').fill('a-good-new-password')
  await page.locator('.shell-card button[type=submit]').click()
  await expect(page.locator('.shell-card h1')).toContainText('changed')
  expect(reset).toEqual({ token: 'stand-in-token-abcdefghijklmnop', new_password: 'a-good-new-password' })
  await page.locator('.shell-btn--primary').click()
  await expect(page.locator('.sky-gate-form')).toBeVisible()
})

test('the connection banner: service down, back, offline', async ({ page, context }) => {
  await page.goto('/')
  await expect(page.locator('.sky-gate-form')).toBeVisible()
  // the reading service's address, as this build was given it (its security policy names it)
  const backend = await page.evaluate(() =>
    document.querySelector('meta[http-equiv="Content-Security-Policy"]').content.match(/connect-src 'self' (\S+)/)[1])
  const ask = () => page.evaluate(url => fetch(`${url}/auth/config`).catch(() => null), backend)
  await context.route(api('auth/config'), r => r.abort('connectionrefused'))
  await ask()
  await expect(page.locator('.shell-banner.is-down')).toBeVisible()
  await context.unroute(api('auth/config'))
  await context.route(api('auth/config'), r => json(r, 200, { password_reset: false }))
  // "connected again" shows for a few seconds only: watch for it before asking
  const back = page.waitForSelector('.shell-banner.is-back')
  await ask()
  await back
  await context.setOffline(true)
  await expect(page.locator('.shell-banner.is-offline')).toBeVisible()
  await context.setOffline(false)
})
