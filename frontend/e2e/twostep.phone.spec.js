import { test, expect, api, json, READER, expectNoSidewaysScroll } from './site.js'

// Two-step sign-in is offered to every account, on the phone site too.

for (const lang of ['en', 'ta']) {
  test.describe(lang === 'ta' ? 'in Tamil' : 'in English', () => {
    test.use({ lang, user: READER, site: 'simple' })

    test('a reader turns on two-step sign-in and keeps the recovery codes', async ({ page }) => {
      const qr = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 21 21"><rect width="7" height="7"/><rect x="14" width="7" height="7"/><rect y="14" width="7" height="7"/></svg>'
      await page.route(api('auth/2fa/setup'), r => json(r, 200, { secret: 'JBSWY3DPEHPK3PXPJBSWY3DP', uri: 'otpauth://totp/Test:meena?secret=JBSWY3DPEHPK3PXP&issuer=Test', qr_svg: qr }))
      await page.route(api('auth/2fa/enable'), r => JSON.parse(r.request().postData()).code === '123456'
        ? json(r, 200, { enabled: true, recovery_codes: Array.from({ length: 10 }, (_, i) => `abcd${i}-efgh${i}`) })
        : json(r, 422, { detail: 'That code is not right. Check the phone’s clock and try the newest code.' }))

      await page.goto('/')
      await page.locator('.m-tab').nth(2).click()
      const row = page.locator('section[aria-labelledby=m-acct-title] details').nth(1)
      await expect(row.locator('.m-disclose-state')).not.toHaveClass(/is-on/)
      await row.locator('summary').click()
      await row.locator('.m-btn--primary').click()
      await expect(row.locator('.m-acct-qr')).toBeVisible()
      await expectNoSidewaysScroll(page)

      await row.locator('input').fill('000000')
      await row.locator('button[type=submit]').click()
      await expect(row.locator('.m-acct-error')).toContainText(lang === 'ta' ? 'சரியில்லை' : 'not right')
      await row.locator('input').fill('123456')
      await row.locator('button[type=submit]').click()
      await expect(row.locator('.m-acct-codes li')).toHaveCount(10)
      await expectNoSidewaysScroll(page)
      await expect(row.locator('.m-disclose-state')).toHaveClass(/is-on/)
      expect(await page.evaluate(() => JSON.parse(localStorage.getItem('cict_session')).user.two_factor)).toBe(true)
    })
  })
}
