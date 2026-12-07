import { test, expect, type Page, type BrowserContext } from '@playwright/test'
import { readFileSync } from 'node:fs'

/*
 * The spec's happy path: add sets → mark parts → Find Piece → Missing list →
 * export, plus the acceptance criteria that can be checked automatically.
 * Runs in sample mode (no Rebrickable key), so it is repeatable and offline-safe.
 * Steps share one phone session and run in order.
 */

test.describe.configure({ mode: 'serial' })

let ctx: BrowserContext
let page: Page

const main = () => page.locator('main')
const toast = () => page.locator('[aria-live="polite"]')
const tab = (name: string) => page.locator('nav').getByRole('button', { name })

test.beforeAll(async ({ browser }) => {
  ctx = await browser.newContext({ ...test.info().project.use, acceptDownloads: true })
  page = await ctx.newPage()
  page.on('dialog', (d) => d.accept())
  await page.goto('/')
})

test.afterAll(async () => {
  await ctx.close()
})

test('add sets: one by number, one by name, and a pasted list', async () => {
  await page.getByRole('button', { name: 'Add set' }).click()
  await expect(page.getByText('Sample mode')).toBeVisible()
  await page.getByLabel('Set number').fill('90001')
  await page.getByRole('button', { name: 'Look up' }).click()
  await page.locator('section[aria-label="Add sets"]').getByRole('button', { name: 'Add', exact: true }).click()
  await expect(main().getByText('Harbour Lighthouse')).toBeVisible()

  await page.getByRole('button', { name: 'Add set' }).click()
  await page.getByLabel('Set number').fill('castle')
  await page.getByRole('button', { name: 'Look up' }).click()
  await page.locator('section[aria-label="Add sets"]').getByRole('button', { name: 'Add', exact: true }).click()
  await expect(main().getByText('Castle Gatehouse')).toBeVisible()

  await page.getByRole('button', { name: 'Add set' }).click()
  await page.getByRole('tab', { name: 'Paste a list' }).click()
  await page.getByLabel('Set numbers').fill('90004\n90003')
  await page.getByRole('button', { name: 'Add 2 sets' }).click()
  await expect(page.getByText('Adding sets · 2 of 2')).toBeVisible({ timeout: 30_000 })
  await page.getByRole('button', { name: 'Done' }).click()
  await expect(main().locator('li')).toHaveCount(4)
})

test('acceptance 6: each set shows its location, and the list filters by Storage / Display', async () => {
  await main().getByText('Treehouse').click()
  await page.getByRole('button', { name: /Edit$/ }).click() // status and location fold into one line
  await page.getByLabel('Location').selectOption('Display')
  await page.getByLabel('Where exactly').fill('Living room shelf')
  await page.getByLabel('Where exactly').blur()
  await page.goBack()
  await expect(main().getByText('Display · Living room shelf')).toBeVisible()
  await page.getByRole('button', { name: 'Display 1' }).click()
  await expect(main().locator('li')).toHaveCount(1)
  await page.getByRole('button', { name: 'Storage 3' }).click()
  await expect(main().locator('li')).toHaveCount(3)
  await page.getByRole('button', { name: 'All 4' }).click()
})

test('mark parts found in a set, with undo', async () => {
  await main().getByText('Harbour Lighthouse').click()
  await page.getByRole('button', { name: /Edit$/ }).click()
  await page.getByLabel('Status').selectOption('Building')
  const row = page.getByLabel('Found one Brick 2 x 4, Red')
  await row.click()
  await row.click()
  await expect(toast()).toContainText('Brick 2 x 4, Red → 2/4')
  await toast().getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByText('1 of 39 pieces')).toBeVisible()
  await page.goBack()
})

test('acceptance 2 and 3: Find Piece lists only my sets, still-needed first, and +1 updates progress at once', async () => {
  await tab('Find Piece').click()
  await expect(page.getByLabel('Find a piece')).toBeFocused()
  await page.getByLabel('Find a piece').fill('3001')
  await main().locator('li').first().click()
  await page.getByRole('button', { name: /^Red/ }).click()
  const cards = main().locator('.card .font-semibold')
  // Lighthouse is Building, so it is the best match; the Fire Station also needs red 2x4s.
  await expect(cards.nth(0)).toHaveText('Harbour Lighthouse')
  await expect(page.getByText('Best match')).toBeVisible()
  await expect(main().getByText('Fire Station')).toBeVisible()
  await expect(main().getByText('Treehouse')).toHaveCount(0) // doesn't use red 2x4s

  await page.getByRole('button', { name: '+1 Found' }).first().click()
  await expect(toast()).toContainText('Harbour Lighthouse (2/4)')
  await tab('Sets').click()
  await expect(main().getByRole('img', { name: /^2 of 39 pieces/ })).toBeVisible()
})

test('acceptance 4: Missing list is right and pieces move Needed → Ordered → Received → Installed', async () => {
  await tab('Missing').click()
  const totals = page.getByRole('group', { name: 'Show' })
  await expect(totals).toContainText('Needed')
  const neededBefore = Number((await totals.getByRole('button').first().innerText()).split('\n')[0].replace(/,/g, ''))
  // 4 sample sets: 39 + 34 + 20 + 22 countable pieces, 2 found.
  expect(neededBefore).toBe(39 + 34 + 20 + 22 - 2)

  // With more than three sets, each set starts folded: open the Fire Station.
  await page.getByRole('button', { name: /^Fire Station/ }).click()
  await page.getByLabel('Select Brick 2 x 4, Red').first().click()
  await page.getByRole('button', { name: 'Mark ordered…' }).click()
  await page.getByLabel('Order number').fill('E2E-1')
  await page.getByLabel('How many Brick 2 x 4').fill('2')
  await page.getByRole('button', { name: /pieces ordered/ }).click()
  await expect(toast()).toContainText('Ordered 2 pieces')

  await page.getByLabel('Select Brick 2 x 4, Red').first().click()
  await page.getByRole('toolbar', { name: 'Selected pieces' }).getByRole('button', { name: 'Received' }).click()
  await expect(toast()).toContainText('2 pieces received')

  await page.getByLabel('Select Brick 2 x 4, Red').first().click()
  await page.getByRole('toolbar', { name: 'Selected pieces' }).getByRole('button', { name: 'Installed' }).click()
  const sheet = page.getByRole('dialog', { name: 'Put pieces into sets' })
  await expect(sheet.getByText('ordered for this set')).toBeVisible()
  await sheet.getByRole('button', { name: /Put 2 in sets/ }).click()
  await expect(toast()).toContainText('Installed: 2 → Fire Station')
  await expect(totals.getByRole('button').first()).toContainText(String(neededBefore - 2))
})

test('export: BrickLink wanted list and CSV', async () => {
  await page.getByRole('button', { name: 'Export' }).click()
  const [xml] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download XML' }).click()])
  const xmlText = readFileSync(await xml.path(), 'utf8')
  expect(xmlText).toMatch(/^<INVENTORY>/)
  expect(xmlText).toContain('<ITEMTYPE>P</ITEMTYPE>')
  expect(xmlText).toMatch(/<ITEMID>3001<\/ITEMID>\s*<COLOR>5<\/COLOR>\s*<MINQTY>\d+<\/MINQTY>/)
  const [csv] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download CSV' }).click()])
  expect(readFileSync(await csv.path(), 'utf8').split('\r\n')[0]).toContain('Set number,Set name,Part number')
  await page.getByRole('button', { name: 'Close' }).click()
})

test('acceptance 7: after closing, going offline and reopening, data and lookup still work', async () => {
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload() // let the offline cache take control of the page
  await page.evaluate(() => navigator.serviceWorker.ready)
  await ctx.setOffline(true)
  await page.close()
  page = await ctx.newPage()
  await page.goto('/')
  await expect(main().getByText('Harbour Lighthouse')).toBeVisible()
  await tab('Find Piece').click()
  await page.getByLabel('Find a piece').fill('slope')
  await expect(main().locator('li').first()).toContainText('Slope')
  await ctx.setOffline(false)
})

test('acceptance 8: a backup restores into a fresh browser, history included', async ({ browser }) => {
  await tab('Overview').click()
  await page.getByRole('button', { name: 'Settings' }).click()
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export backup' }).click()])
  const file = await dl.path()
  expect(readFileSync(file, 'utf8')).not.toContain('rebrickableApiKey')

  const fresh = await browser.newContext({ ...test.info().project.use })
  const p2 = await fresh.newPage()
  p2.on('dialog', (d) => d.accept())
  await p2.goto('/')
  await p2.locator('nav').getByRole('button', { name: 'Overview' }).click()
  await p2.getByRole('button', { name: 'Settings' }).click()
  await p2.locator('input[type=file]').setInputFiles(file)
  await expect(p2.getByText('Restored 4 sets.')).toBeVisible()
  await p2.locator('nav').getByRole('button', { name: 'Sets' }).click()
  await p2.locator('main').getByText('Fire Station').click()
  await expect(p2.getByText(/pieces · \d+%/)).toContainText('2 of 20')
  await p2.getByRole('tab', { name: 'history' }).click()
  await expect(p2.getByText('Added set')).toBeVisible()
  await fresh.close()
})
