import { test, expect, api, json, READER, expectNoSidewaysScroll, samplePhoto, GOOGLE_TOKEN, standInGoogle } from './site.js'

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

// a photo with three lines, read and translated by stand-in services
async function standInReading(page) {
  // three level lines, in the shape /detect-lines gives
  const line = (id, y) => ({ id, a: 0, b: y, x0: 80, x1: 1080, up: 55, down: 55, boxes: 8, pts: [[80, y - 55], [1080, y - 55], [1080, y + 55], [80, y + 55]] })
  await page.route(api('detect-lines'), r => json(r, 200, { width: 1200, height: 800, lines: [line(1, 175), line(2, 355), line(3, 535)] }))
  await page.route(api('translate'), r => {
    const letters = ['வ', 'ட', 'க', 'ரை', 'ய', 'ர', 'சு']
    return json(r, 200, { words: letters.map((c, i) => ({ id: i + 1, x: 100 + i * 60, y: 140, w: 50, h: 60, modern_tamil: c, confidence: 0.9, line: 1 })), alternative_sentences: [], full_sentence: letters.join(' ') })
  })
  await page.route(api('refine-ai'), r => json(r, 200, {
    ai_refined_sentence: 'வடகரை யரசு', modern_tamil_sentence: 'வடகரையில் அரசு', english_translation: 'The king, on the northern bank.',
    tamil_meaning: 'வடக்குக் கரையில் அரசனின் ஆட்சி இருந்தது.', plain_english: 'The king ruled on the northern bank.',
    ai_meaning: 'ஓர் இடத்தையும் அரசனையும் குறிக்கும் சிறு வரி.', english_meaning: 'A short line naming a place and the king.', line_breakdown: [],
  }))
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

