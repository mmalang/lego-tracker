import { test, expect } from '@playwright/test'

/* Deleting a set: the button at the top of its page, and swiping right in the list. */
test('delete a set from its page or by swiping right, with undo', async ({ page }) => {
  page.on('dialog', (d) => d.accept())
  await page.goto('/')
  await page.getByRole('button', { name: 'Add set' }).click()
  await page.getByRole('tab', { name: 'Paste a list' }).click()
  await page.getByLabel('Set numbers').fill('90001\n90002\n90003')
  await page.getByRole('button', { name: 'Add 3 sets' }).click()
  await expect(page.getByText('Adding sets · 3 of 3')).toBeVisible({ timeout: 30_000 })
  await page.getByRole('button', { name: 'Done' }).click()
  const rows = page.locator('main ul > li')
  await expect(rows).toHaveCount(3)

  // From the set's page: Delete set is at the top.
  await page.locator('main').getByText('Treehouse').click()
  const del = page.getByRole('button', { name: 'Delete set' })
  const box = await del.boundingBox()
  expect(box!.y).toBeLessThan(120)
  await del.click()
  await expect(rows).toHaveCount(2)

  // Swipe right on a row.
  const row = page.locator('main li', { hasText: 'Castle Gatehouse' })
  const r = (await row.boundingBox())!
  await page.mouse.move(r.x + 60, r.y + r.height / 2)
  await page.mouse.down()
  for (let x = 70; x <= 220; x += 15) await page.mouse.move(r.x + x, r.y + r.height / 2 + 2)
  await page.mouse.up()
  await expect(rows).toHaveCount(1)
  await expect(page.locator('main')).not.toContainText('Castle Gatehouse')
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(rows).toHaveCount(2)

  // A short drag snaps back and doesn't delete or open the set.
  const r2 = (await row.boundingBox())!
  await page.mouse.move(r2.x + 60, r2.y + r2.height / 2)
  await page.mouse.down()
  await page.mouse.move(r2.x + 100, r2.y + r2.height / 2)
  await page.mouse.up()
  await expect(rows).toHaveCount(2)
  await expect(page.getByRole('button', { name: 'Delete set' })).toHaveCount(0)
})
