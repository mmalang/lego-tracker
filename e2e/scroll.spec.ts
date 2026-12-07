import { test, expect } from '@playwright/test'

/*
 * iPhone "tap the status bar to scroll to the top" only works when the page
 * itself scrolls, not a box inside it. Check that long screens scroll the page.
 */
test('long screens scroll the page itself', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Add set' }).click()
  await page.getByRole('tab', { name: 'Paste a list' }).click()
  await page.getByLabel('Set numbers').fill('90001\n90002\n90003\n90004')
  await page.getByRole('button', { name: 'Add 4 sets' }).click()
  await expect(page.getByText('Adding sets · 4 of 4')).toBeVisible({ timeout: 30_000 })
  await page.getByRole('button', { name: 'Done' }).click()
  await expect(page.locator('main').getByText('Harbour Lighthouse')).toBeVisible()
  await page.setViewportSize({ width: 390, height: 400 }) // make sure the list is longer than the screen

  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
  expect(await page.locator('main').evaluate((m) => getComputedStyle(m).overflowY)).toBe('visible')
})
