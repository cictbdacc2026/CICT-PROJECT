import { test, expect, api, json, READER, expectNoSidewaysScroll, samplePhoto, GOOGLE_TOKEN, standInGoogle, standInReading, standInDevice, JOB_DONE } from './site.js'

// The phone site, kept as a backup to the temple site on phones (also run at
// 320 px wide): sign-in with a forgotten password and the authenticator code,
// the account tab, the photo guide before the camera, the choice of what to
// read, and the report form under a reading.

test.use({ site: 'simple' })

for (const lang of ['en', 'ta']) {
  test.describe(lang === 'ta' ? 'in Tamil' : 'in English', () => {
    test.use({ lang })
    const ta = lang === 'ta'

    test('sign in: forgotten password, then the code', async ({ page }) => {
      await page.route(api('auth/forgot'), r => json(r, 200, { ok: true }))
      await page.route(api('auth/login'), r => json(r, 200, { mfa_required: true, mfa_token: 'half-way' }))
      await page.route(api('auth/login/2fa'), r => JSON.parse(r.request().postData()).code === '654321'
        ? json(r, 200, { token: 'stand-in-2', user: { ...READER, two_factor: true } })
        : json(r, 401, { detail: 'That code is not right. Try the newest code in the app.' }))

      await page.goto('/')
      await page.locator('.m-actionbar button', { hasText: ta ? /^உள்நுழை$/ : /^Sign in$/ }).click()
      const form = page.locator('.m-auth-form')
      await form.click({ position: { x: 5, y: 5 } }) // the first touch frees the fields
      await form.locator('.m-auth-forgot button').click()
      await form.locator('input[type=email]').fill('someone@example.com')
      await form.locator('button[type=submit]').click()
      await expect(page.locator('.m-auth-sent')).toBeVisible()

      await form.locator('.m-auth-switch button').click()
      await form.click({ position: { x: 5, y: 5 } })
      await form.locator('input[type=email]').fill(READER.email)
      await form.locator('input[type=password]').fill('any-password-1')
      await form.locator('button[type=submit]').click()
      const code = form.locator('input[autocomplete=one-time-code]')
      await code.fill('111111')
      await form.locator('button[type=submit]').click()
      await expect(page.locator('.m-form-error')).toContainText(ta ? 'குறியீடு சரியில்லை' : 'not right')
      await expectNoSidewaysScroll(page)
      await code.fill('654321')
      await form.locator('button[type=submit]').click()
      await expect(page.locator('.m-tabbar')).toBeVisible()
    })
  })
}

test.describe('signed in', () => {
  test.use({ user: READER })

  test('the account tab: password, download, sign out everywhere, delete', async ({ page }) => {
    let ended = false
    let deleted = false
    await page.route(api('auth/password'), r => JSON.parse(r.request().postData()).current_password === 'right-password'
      ? json(r, 200, { token: 'stand-in-3', user: READER })
      : json(r, 403, { detail: 'The password is not right, so the password was not changed.' }))
    await page.route(api('auth/readings/export'), r => json(r, 200, { exported_at: '2026-12-11T10:00:00+00:00', account: { name: READER.name, email: READER.email, role: 'user', created_at: '2026-11-01T10:00:00+00:00' }, readings: [], reports: [] }))
    await page.route(api('auth/logout-all'), r => { ended = true; return json(r, 200, { ok: true }) })
    await page.route(api('auth/me/delete'), r => {
      if (JSON.parse(r.request().postData()).password !== 'right-password') return json(r, 403, { detail: 'The password is not right, so the account was not deleted.' })
      deleted = true
      return json(r, 200, { deleted: true })
    })

    await page.goto('/')
    await page.locator('.m-tab').nth(2).click()
    const rows = page.locator('section[aria-labelledby=m-acct-title] details')
    await expect(rows).toHaveCount(4) // password, two-step sign-in, download, sign out everywhere

    await rows.nth(0).locator('summary').click()
    const pw = rows.nth(0).locator('input')
    await pw.nth(0).fill('wrong')
    await pw.nth(1).fill('a-new-password-26')
    await rows.nth(0).locator('button[type=submit]').click()
    await expect(rows.nth(0).locator('.m-acct-error')).toContainText('not right')
    await pw.nth(0).fill('right-password')
    await rows.nth(0).locator('button[type=submit]').click()
    await expect(rows.nth(0).locator('.m-acct-ok')).toBeVisible()

    await rows.nth(2).locator('summary').click()
    const [download] = await Promise.all([page.waitForEvent('download'), rows.nth(2).locator('.m-btn--primary').first().click()])
    expect(download.suggestedFilename()).toMatch(/\.(txt|json)$/)

    await rows.nth(3).locator('summary').click()
    await rows.nth(3).locator('button').first().click()
    expect(ended).toBe(false) // it asks first
    await expectNoSidewaysScroll(page)

    const del = page.locator('.m-acct-delete')
    await del.locator('button').first().click()
    await del.locator('input[type=password]').fill('nope')
    await del.locator('button[type=submit]').click()
    await expect(del.locator('.m-acct-error')).toContainText('not right')
    expect(deleted).toBe(false)
    await del.locator('input[type=password]').fill('right-password')
    await del.locator('button[type=submit]').click()
    await expect(page.locator('.m-welcome')).toBeVisible()
    expect(deleted).toBe(true)
  })

  test('a reading, and a report about it', async ({ page }) => {
    let report = null
    await standInReading(page)
    await page.route(api('reports'), r => { report = JSON.parse(r.request().postData()); return json(r, 201, { id: 5 }) })

    await page.goto('/')
    await page.locator('input[type=file]:not([capture])').setInputFiles(await samplePhoto(page))
    // once the lines are found, a sheet asks what to read
    const sheet = page.locator('.m-sheet')
    await expect(sheet).toContainText('What would you like to read?')
    await expect(sheet).toContainText('3 lines found')
    await expectNoSidewaysScroll(page)
    await sheet.locator('.m-option').first().click()
    await expect(sheet).toHaveCount(0)
    await expect(page.locator('.m-seg [aria-checked=true]')).toContainText('Lines')
    await page.locator('.m-chip').nth(1).click()
    await page.locator('.m-actionbar button', { hasText: 'Start' }).click()
    await expect(page.locator('.m-result')).toBeVisible()
    // two cards: as carved, and what it says, in Tamil and in English
    const cards = page.locator('.m-result .m-card')
    await expect(cards).toHaveCount(2)
    await expect(cards.nth(0)).toContainText('Tamil, as read from the stone')
    await expect(cards.nth(1).locator('.m-meaning-title')).toHaveText('Meaning')
    const ta = cards.nth(1).locator('.m-bi-col--ta'), en = cards.nth(1).locator('.m-bi-col--en')
    await expect(ta.locator('.m-bi-ta')).toHaveText('வடக்குக் கரையில் அரசனின் ஆட்சி இருந்தது.')
    await expect(en.locator('.m-bi-en')).toHaveText('The king ruled on the northern bank.')
    // on an upright phone the English is under the Tamil, at full width
    const [tb, eb] = [await ta.boundingBox(), await en.boundingBox()]
    expect(eb.y).toBeGreaterThan(tb.y + tb.height - 1)
    expect(Math.abs(eb.width - tb.width)).toBeLessThan(2)
    // the note on the inscription, in both languages too
    const about = page.locator('.m-result .m-bi--quiet')
    await expect(about).toContainText('ஓர் இடத்தையும் அரசனையும் குறிக்கும் சிறு வரி.')
    await expect(about).toContainText('A short line naming a place and the king.')

    await page.locator('.m-report-open').click()
    const form = page.locator('.m-report-form')
    await form.locator('button[type=submit]').click()
    await expect(form.locator('.m-acct-error')).toBeVisible() // a report needs a note
    expect(report).toBeNull()
    await form.locator('.m-report-kind').nth(1).click()
    await form.locator('textarea').fill('Line 2: the last letter looks like ண.')
    await form.locator('button[type=submit]').click()
    await expect(page.locator('.m-report-ok')).toBeVisible()
    await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('.m-report-ok'))).toBe(true) // the thanks is read out
    expect(report).toMatchObject({ kind: 'translation', message: 'Line 2: the last letter looks like ண.' })
    expect(report.reading).toBeTruthy()
    await expectNoSidewaysScroll(page)
  })
})

test.describe('in Tamil, the phone on its side', () => {
  test.use({ user: READER, lang: 'ta', viewport: { width: 860, height: 390 } })

  test('the meaning still comes in Tamil and in English, side by side', async ({ page }) => {
    await standInReading(page)
    await page.goto('/')
    await page.locator('input[type=file]:not([capture])').setInputFiles(await samplePhoto(page))
    await page.locator('.m-sheet .m-option').first().click()
    await page.locator('.m-chip').nth(1).click()
    await page.locator('.m-actionbar .m-btn--primary').click()
    const card = page.locator('.m-result .m-card--meaning')
    await expect(card.locator('.m-meaning-title')).toHaveText('பொருள்')
    const ta = card.locator('.m-bi-col--ta'), en = card.locator('.m-bi-col--en')
    await expect(ta.locator('.m-bi-ta')).toHaveText('வடக்குக் கரையில் அரசனின் ஆட்சி இருந்தது.')
    await expect(en.locator('.m-bi-en')).toHaveText('The king ruled on the northern bank.')
    const [tb, eb] = [await ta.boundingBox(), await en.boundingBox()]
    expect(eb.x).toBeGreaterThan(tb.x + tb.width - 1) // English on the right
    expect(Math.abs(eb.y - tb.y)).toBeLessThan(2)
    await expect(page.locator('.m-result .m-bi--quiet')).toContainText('A short line naming a place and the king.')
    await expectNoSidewaysScroll(page)
  })
})

test.describe('the camera', () => {
  test.use({ user: READER })

  test('a guide to photographing the stone comes first, then the camera', async ({ page }) => {
    await page.goto('/')
    const take = page.locator('.m-start-actions .m-btn--primary')
    await take.click()
    const sheet = page.locator('.m-sheet[role=dialog]')
    await expect(sheet).toContainText('How to photograph an inscription')
    await expect(sheet.locator('.m-guide-tips li')).toHaveCount(4)
    await expect(sheet.locator('.m-guide-go')).toBeFocused()
    await expectNoSidewaysScroll(page)
    // the whole sheet is on the screen, its buttons in reach (once it has risen)
    await sheet.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)))
    const box = await sheet.boundingBox()
    const view = page.viewportSize()
    expect(box.y).toBeGreaterThanOrEqual(0)
    expect(box.y + box.height).toBeLessThanOrEqual(view.height + 1)

    await sheet.locator('.m-sheet-actions .m-btn').first().click() // Cancel
    await expect(sheet).toHaveCount(0)
    await expect(take).toBeFocused()

    // Back closes it too
    await take.click()
    await expect(sheet).toBeVisible()
    await page.goBack()
    await expect(sheet).toHaveCount(0)

    await take.click()
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), sheet.locator('.m-guide-go').click()])
    expect(await chooser.element().getAttribute('capture')).toBe('environment')
    await expect(sheet).toHaveCount(0)
  })
})

test('continue with Google, at the top of the sign-in screen', async ({ page }) => {
  let sent = null
  await standInGoogle(page)
  await page.route(api('auth/google'), r => { sent = JSON.parse(r.request().postData()); return json(r, 200, { token: 'stand-in-g', user: { ...READER, google: true } }) })
  await page.goto('/')
  await page.locator('.m-actionbar button', { hasText: /^Sign in$/ }).click()
  const form = page.locator('.m-auth-form')
  const button = form.locator('.m-google .stand-in-google')
  await expect(button).toHaveAttribute('data-text', 'continue_with')
  await expect(form.locator('.m-or')).toBeVisible()
  await expectNoSidewaysScroll(page)
  await button.click()
  expect(sent).toEqual({ credential: GOOGLE_TOKEN })
  await expect(page.locator('.m-tabbar')).toBeVisible()
})


test.describe('a reading carries on, and is kept', () => {
  test.use({ user: READER })

  const readLineTwo = async page => {
    await page.goto('/')
    await page.locator('input[type=file]:not([capture])').setInputFiles(await samplePhoto(page))
    await page.locator('.m-sheet .m-option').first().click()
    await page.locator('.m-chip').nth(1).click()
  }

  test('real steps; saved, named and placed; copied, shared and printed', async ({ page }) => {
    await standInDevice(page)
    const sent = await standInReading(page)
    await readLineTwo(page)
    // a small copy of the photo is kept only when asked
    const keep = page.locator('.m-keep input')
    await expect(keep).not.toBeChecked()
    await keep.check()
    await page.locator('.m-actionbar button', { hasText: 'Start' }).click()
    await expect(page.locator('.m-progress')).toContainText('Waiting for its turn: 1 ahead')
    await expect(page.locator('.m-result')).toBeVisible()
    expect(sent.form).toContain('name="keep_photo"\r\n\r\ntrue')
    expect(sent.form).toContain('name="labels_json"\r\n\r\n[2]')
    expect(sent.polls).toBeGreaterThanOrEqual(2)
    await expect(page.locator('.m-saved-note')).toContainText('Saved to your readings')

    // a title, the place and notes
    await page.locator('.m-details .m-link').click()
    const form = page.locator('.m-details-form')
    await expect(form.locator('input').first()).toBeFocused()
    await form.locator('input').nth(0).fill('Gift of land')
    await form.locator('input').nth(1).fill('Uthirakosamangai, Ramanathapuram')
    await form.locator('textarea').fill('West wall')
    await expectNoSidewaysScroll(page)
    await form.locator('button[type=submit]').click()
    await expect(page.locator('.m-details-place')).toHaveText('Uthirakosamangai, Ramanathapuram')
    expect(sent.changes[0]).toEqual({ title: 'Gift of land', place: 'Uthirakosamangai, Ramanathapuram', notes: 'West wall' })

    // all of it, in both languages, with the reminder
    const tools = page.locator('.m-result .m-tools')
    await tools.locator('button', { hasText: 'Copy all' }).click()
    await expect(tools.locator('button', { hasText: 'Copied' })).toBeVisible()
    const copied = await page.evaluate(() => window.__copied)
    for (const part of ['Gift of land', 'Uthirakosamangai', 'வடகரை யரசு', 'வடக்குக் கரையில் அரசனின் ஆட்சி இருந்தது.', 'The king ruled on the northern bank.', 'West wall', 'machine reading']) {
      expect(copied).toContain(part)
    }
    await tools.locator('button', { hasText: 'Share' }).click()
    expect(await page.evaluate(() => window.__shared.text)).toContain('The king ruled on the northern bank.')

    // the reading sheet: the Institute, the reading, the photo, the reminder
    await tools.locator('button', { hasText: 'Print' }).click()
    await expect.poll(() => page.evaluate(() => window.__printed || '')).toContain('Central Institute of Classical Tamil')
    const printed = await page.evaluate(() => window.__printed)
    for (const part of ['Gift of land', 'Uthirakosamangai, Ramanathapuram', 'வடகரை யரசு', 'வடக்குக் கரையில் அரசனின் ஆட்சி இருந்தது.', 'The king ruled on the northern bank.', 'West wall', 'A machine reading, a draft.']) {
      expect(printed).toContain(part)
    }
    expect(await page.evaluate(() => window.__printedPhoto)).toBe(true)
    await expectNoSidewaysScroll(page)
  })

  test('stopping a reading stops it on the server', async ({ page }) => {
    const sent = await standInReading(page, { done: { id: 'job-1', stage: 'reading', filename: 'stone.jpg', choice: 'lines', labels: [2] } })
    await readLineTwo(page)
    await page.locator('.m-actionbar button', { hasText: 'Start' }).click()
    await expect(page.locator('.m-progress')).toBeVisible()
    await page.locator('.m-actionbar button', { hasText: 'Stop reading' }).click()
    await expect(page.locator('.m-actionbar button', { hasText: 'Start' })).toBeVisible()
    await expect.poll(() => sent.stopped).toBe(true)
    expect(await page.evaluate(() => localStorage.getItem('tirs-reading-job'))).toBeNull()
  })

  test('a reading under way when the page was closed comes back', async ({ page }) => {
    await standInReading(page)
    await page.addInitScript(u => {
      if (!sessionStorage.getItem('e2e-once')) {
        sessionStorage.setItem('e2e-once', '1')
        localStorage.setItem('tirs-reading-job', JSON.stringify({ id: 'job-1', user: u, name: 'stone.jpg', choice: 'lines', labels: [2], at: Date.now() }))
      }
    }, READER.id)
    await page.goto('/')
    await expect(page.locator('.m-result')).toBeVisible()
    await expect(page.locator('.m-result-scope')).toContainText('line 2')
    await expect(page.locator('.m-photo-away')).toContainText('not shown here')
    await expect(page.locator('.m-bi-en').first()).toHaveText('The king ruled on the northern bank.')
    expect(await page.evaluate(() => localStorage.getItem('tirs-reading-job'))).toBeNull()
  })

  test('readings: a search, their photos and places, and older ones', async ({ page }) => {
    const asked = []
    const row = (id, extra = {}) => ({ id, created_at: '2026-12-13T09:00:00+00:00', filename: `s${id}.jpg`, reading: `வடகரை ${id}`, modern_tamil: null, meaning_ta: null, english: `Reading ${id}`, title: null, place: null, notes: null, has_photo: false, ...extra })
    const gift = row(3, { title: 'Gift of land', place: 'Uthirakosamangai' })
    await page.route(api('auth/readings'), r => {
      const u = new URL(r.request().url())
      asked.push(u.search)
      if (u.searchParams.get('q')) return json(r, 200, { readings: [gift], more: false })
      if (u.searchParams.get('before')) return json(r, 200, { readings: [row(1)], more: false })
      return json(r, 200, { readings: [row(6, { has_photo: true, title: 'With a photo' }), row(5), row(4), gift, row(2)], more: true })
    })
    const photo = await samplePhoto(page)
    let photos = 0
    await page.route(api('auth/readings/6/photo'), r => { photos++; return r.fulfill({ status: 200, contentType: 'image/jpeg', body: photo.buffer }) })
    await page.goto('/')
    await page.locator('.m-tab', { hasText: 'Readings' }).click()
    await expect(page.locator('.m-entry')).toHaveCount(5)
    await expect(page.locator('.m-entry-thumb img')).toHaveCount(1)
    expect(photos).toBe(1)
    await expect(page.locator('.m-entry-place')).toHaveText('Uthirakosamangai')
    await expect(page.locator('.m-entry-title').first()).toHaveText('With a photo')
    await page.locator('.m-older').click()
    await expect(page.locator('.m-entry')).toHaveCount(6)
    expect(asked.some(q => q.includes('before=2'))).toBe(true)
    await page.locator('.m-search input').fill('gift')
    await expect(page.locator('.m-entry')).toHaveCount(1)
    expect(asked.some(q => q.includes('q=gift'))).toBe(true)
    await expect(page.locator('.m-search-count')).toHaveText('1 found')
    await expectNoSidewaysScroll(page)
  })
})
