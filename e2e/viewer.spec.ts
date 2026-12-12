import { test, expect } from '@playwright/test'
import { execFileSync } from 'node:child_process'

/*
 * Tap a part picture: a big view opens, with a 3D tab. The 3D files come from
 * the LDraw library on GitHub; the test serves them from a local fetch so it
 * also checks the real model files load and draw.
 */
test.use({ launchOptions: { args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] } })

test('open a piece big, then in 3D', async ({ page }) => {
  test.skip(!process.env.LDRAW_ONLINE, 'needs the LDraw library online (set LDRAW_ONLINE=1)')
  await page.route('https://raw.githubusercontent.com/**', async (route) => {
    try {
      const body = execFileSync('curl', ['-sf', '-m', '20', route.request().url()])
      await route.fulfill({ body, headers: { 'access-control-allow-origin': '*', 'content-type': 'text/plain' } })
    } catch {
      await route.fulfill({ status: 404, body: 'not found', headers: { 'access-control-allow-origin': '*' } })
    }
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Add set' }).click()
  await page.getByLabel('Set number').fill('90001')
  await page.getByRole('button', { name: 'Look up' }).click()
  await page.locator('section[aria-label="Add sets"]').getByRole('button', { name: 'Add', exact: true }).click()
  await expect(page.getByText('1 set · 0% of pieces found')).toBeVisible()
  await page.locator('main li').getByText('Harbour Lighthouse').click()

  await page.getByRole('button', { name: 'View Brick 1 x 2, Red larger' }).click()
  const dialog = page.getByRole('dialog', { name: 'Brick 1 x 2' })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('tab', { name: '3D' }).click()
  await expect(page.getByTestId('part-3d')).toHaveAttribute('data-state', 'ready', { timeout: 60_000 })
  await page.waitForTimeout(800)
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT })

  // Close returns to the set, where it was.
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByLabel('Found one Brick 1 x 2, Red')).toBeVisible()
})

test('a piece the 3D library lacks says so', async ({ page }) => {
  await page.route('https://raw.githubusercontent.com/**', (route) =>
    route.fulfill({ status: 404, body: 'not found', headers: { 'access-control-allow-origin': '*' } }))
  await page.goto('/')
  await page.getByRole('button', { name: 'Add set' }).click()
  await page.getByLabel('Set number').fill('90001')
  await page.getByRole('button', { name: 'Look up' }).click()
  await page.locator('section[aria-label="Add sets"]').getByRole('button', { name: 'Add', exact: true }).click()
  await expect(page.getByText('1 set · 0% of pieces found')).toBeVisible()
  await page.locator('main li').getByText('Harbour Lighthouse').click()
  await page.getByRole('button', { name: 'View Brick 1 x 2, Red larger' }).click()
  await page.getByRole('tab', { name: '3D' }).click()
  await expect(page.getByText("There's no 3D model for this piece yet.")).toBeVisible()
  await page.goBack() // phone back gesture closes the viewer
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Harbour Lighthouse' })).toBeVisible()
})
