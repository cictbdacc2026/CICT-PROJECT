import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { test, expect, READER, samplePhoto, standInReading, standInDevice } from './site.js'

// The temple site for a reader: a returning reader opens at the workspace
// (and the 3D scene waits until they walk through again); a reading in the
// workspace is saved, and can be named, copied, emailed and printed; and the
// page carries its link preview.

test.describe('a reader who has walked through before', () => {
  test.use({ user: READER })

  test('opens at the workspace; the scene loads only to walk through again', async ({ page }) => {
    const scene = []
    page.on('request', r => { if (/\/models\/|\/hdri\//.test(r.url())) scene.push(r.url()) })
    await page.addInitScript(() => localStorage.setItem('tirs-walked', '1'))
    await page.goto('/')
    await expect(page.locator('.tj-workspace.is-open')).toBeVisible()
    await expect(page.locator('#tj-reading-title')).toBeVisible()
    const back = page.locator('.wsp-back')
    await expect(back).toContainText('Walk through the temple')
    await page.waitForTimeout(1200)
    expect(scene).toEqual([])
    await back.click()
    await expect(page.locator('.tj-workspace.is-open')).toHaveCount(0)
    expect(await page.evaluate(() => Math.round(scrollY))).toBe(0)
  })

  test('a first visit walks, and the workspace is remembered', async ({ page }) => {
    await page.goto('/')
    await expect(page.locator('.tj-workspace.is-open')).toHaveCount(0)
    expect(await page.evaluate(() => localStorage.getItem('tirs-walked'))).toBeNull()
    await page.locator('.tj-skips .tj-link').click()
    // the walk runs at the scene's frame rate: slow under software rendering beside other tests
    await expect(page.locator('.tj-workspace.is-open')).toBeVisible({ timeout: 45000 })
    await expect.poll(() => page.evaluate(() => localStorage.getItem('tirs-walked'))).toBe('1')
    await expect(page.locator('.wsp-back')).toContainText('Back to the introduction')
  })

  test('a reading in the workspace: saved, named, emailed and printed', async ({ page }) => {
    await standInDevice(page, { share: false })
    const sent = await standInReading(page)
    await page.addInitScript(() => localStorage.setItem('tirs-walked', '1'))
    await page.goto('/')
    await expect(page.locator('.tj-workspace.is-open')).toBeVisible()
    await page.locator('.wsp input[type=file]:not([capture])').first().setInputFiles(await samplePhoto(page))
    await page.locator('.wsp-dialog .wsp-option').first().click()
    await page.locator('.wsp-chip').nth(1).click()
    await expect(page.locator('.wsp-keep input')).not.toBeChecked()
    await page.locator('.wsp-start').click()
    await expect(page.locator('.wsp-process')).toBeVisible()
    await expect(page.locator('.wsp-result')).toBeVisible()
    expect(sent.form).toContain('name="keep_photo"\r\n\r\nfalse')
    await expect(page.locator('.wsp-saved-note')).toContainText('Saved to your readings')
    await expect(page.locator('.wsp-result-scope')).toContainText('line 2')

    await page.locator('.wsp-details .wsp-link').click()
    await page.locator('.wsp-details-form input').nth(1).fill('Thanjavur')
    await page.locator('.wsp-details-form button[type=submit]').click()
    await expect(page.locator('.wsp-details-place')).toHaveText('Thanjavur')

    // without a share sheet, an email instead
    const tools = page.locator('.wsp-result .wsp-tools')
    await expect(tools.locator('button', { hasText: 'Share' })).toHaveCount(0)
    const mail = await tools.locator('a', { hasText: 'Email' }).getAttribute('href')
    expect(decodeURIComponent(mail)).toContain('The king ruled on the northern bank.')
    expect(decodeURIComponent(mail)).toContain('Thanjavur')

    await tools.locator('button', { hasText: 'Print' }).click()
    await expect.poll(() => page.evaluate(() => window.__printed || '')).toContain('Central Institute of Classical Tamil')
    const printed = await page.evaluate(() => window.__printed)
    for (const part of ['Thanjavur', 'வடகரை யரசு', 'வடக்குக் கரையில் அரசனின் ஆட்சி இருந்தது.', 'The king ruled on the northern bank.', 'A machine reading, a draft.']) {
      expect(printed).toContain(part)
    }
  })
})

test('link previews: title, text and picture', () => {
  const html = fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist/index.html'), 'utf8')
  const tag = name => html.match(new RegExp(`<meta (?:property|name)="${name}" content="([^"]*)"`))?.[1]
  expect(tag('og:title')).toContain('Tamil Inscription Reading System')
  expect(tag('og:description')).toContain('Read Tamil inscriptions from a photograph')
  expect(tag('og:image')).toMatch(/^https:\/\/.+\/images\/og-image\.jpg$/)
  expect(tag('og:image:width')).toBe('1200')
  expect(tag('twitter:card')).toBe('summary_large_image')
  expect(tag('twitter:image')).toBe(tag('og:image'))
  expect(fs.existsSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist/images/og-image.jpg'))).toBe(true)
})
