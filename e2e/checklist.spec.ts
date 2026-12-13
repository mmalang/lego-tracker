import { test, expect } from '@playwright/test'

/* Counting pieces keeps the list still; Mark all found and Reset to 0 sit at the top. */
test('the list stays put while counting; mark all and reset', async ({ page }) => {
  page.on('dialog', (d) => d.accept())
  await page.goto('/')
  await page.getByRole('button', { name: 'Add set' }).click()
  await page.getByLabel('Set number').fill('90001')
  await page.getByRole('button', { name: 'Look up' }).click()
  await page.locator('section[aria-label="Add sets"]').getByRole('button', { name: 'Add', exact: true }).click()
  await expect(page.getByText('1 set · 0% of pieces found')).toBeVisible()
  await page.locator('main li').getByText('Harbour Lighthouse').click()

  // Finish the red 1x2 bricks (it would normally drop to the bottom of its card) and check nothing moved.
  const row = page.getByLabel('Found one Brick 1 x 2, Red')
  const pageY = async () => (await row.boundingBox())!.y + (await page.evaluate(() => scrollY))
  await row.click()
  const before = await pageY()
  for (let i = 0; i < 5; i++) await row.click()
  await expect(row).toBeDisabled() // done
  expect(await pageY()).toBeCloseTo(before, 0)

  await page.getByRole('button', { name: 'Mark all found' }).click()
  await expect(page.getByText('All pieces found.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Mark all found' })).toBeDisabled()

  await page.getByRole('button', { name: 'Reset to 0' }).click()
  await expect(page.getByText('0 of 39 pieces · 0%')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Reset to 0' })).toBeDisabled()
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByText('All pieces found.')).toBeVisible()
})

test('mark all of one piece found in one tap', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Add set' }).click()
  await page.getByLabel('Set number').fill('90001')
  await page.getByRole('button', { name: 'Look up' }).click()
  await page.locator('section[aria-label="Add sets"]').getByRole('button', { name: 'Add', exact: true }).click()
  await expect(page.getByText('1 set · 0% of pieces found')).toBeVisible()
  await page.locator('main li').getByText('Harbour Lighthouse').click()

  const row = page.getByLabel('Found one Brick 1 x 2, Red')
  await page.getByRole('button', { name: 'All 6 found: Brick 1 x 2, Red' }).click()
  await expect(row).toBeDisabled()
  await expect(page.getByText('6 of 39 pieces')).toBeVisible()
  await expect(page.getByRole('button', { name: 'All 6 found: Brick 1 x 2, Red' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByText('0 of 39 pieces')).toBeVisible()
})

/* Missing / Found filter: a piece you finish stays on the Missing list (ticked) until you switch filter. */
test('filter pieces by missing or found', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Add set' }).click()
  await page.getByLabel('Set number').fill('90001')
  await page.getByRole('button', { name: 'Look up' }).click()
  await page.locator('section[aria-label="Add sets"]').getByRole('button', { name: 'Add', exact: true }).click()
  await page.locator('main li').getByText('Harbour Lighthouse').click()

  const filters = page.getByRole('group', { name: 'Show pieces' })
  await filters.getByRole('button', { name: 'Found' }).click()
  await expect(page.getByText('No pieces fully found yet.')).toBeVisible()

  await filters.getByRole('button', { name: 'Missing' }).click()
  const row = page.getByLabel('Found one Brick 1 x 2, Red')
  for (let i = 0; i < 6; i++) await row.click()
  await expect(row).toBeDisabled() // done, but still shown
  await page.screenshot({ path: 'test-results/filter-missing.png' })

  await filters.getByRole('button', { name: 'All' }).click()
  await filters.getByRole('button', { name: 'Missing' }).click()
  await expect(row).toHaveCount(0) // gone once the list refreshes

  await filters.getByRole('button', { name: 'Found' }).click()
  await expect(row).toBeVisible()
  await page.screenshot({ path: 'test-results/filter-found.png' })
})
