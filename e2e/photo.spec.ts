import { test, expect } from '@playwright/test'

/*
 * Identify a piece from a photo. The recognition service is replaced by a
 * canned answer, so this runs offline and always gives the same result.
 */

// A valid 2 x 2 PNG, standing in for a phone photo.
// A tall part picture (like a long exhaust pipe): it must fit its box, not be cut off.
const TALL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAADwAAAGQCAIAAAB9N5QEAAABbklEQVR4nO3OMRGAMAAAMdZaqHoWBqTUFTL49nIXAbnWHNu5fh9Ih0lLSwdIS0sHSEtLB0hLSwdIS0sHSEtLB0hLSwfsmb6fdzvS0tIB0tLSAdLS0gHS0tIB0tLSAdLS0gHS0tIB0tLSAdLS0gHS0tIB0tLSAdLS0gHS0tIB0tLSAdLS0gHS0tIB0tLSAdLS0gHS0tIB0tLSAdLS0gHS0tIB0tLSAdLS0gHS0tIB0tLSAdLS0gHS0tIB0tLSAdLS0gHS0tIB0tLSAdLS0gHS0tIB0tLSAdLS0gHS0tIB0tLSAdLS0gHS0tIB0tLSAdLS0gHS0tIB0tLSAdLS0gHS0tIB0tLSAdLS0gHS0tIB0tLSAdLS0gHS0tIB0tLSAdLS0gHS0tIB0tLSAdLS0gHS0tIB0tLSAdLS0gHS0tIB0tLSAdLS0gHS0sel1xzbkZaWDpCWlg6QlpYOkJaWDpCWlg6QlpYOkJaWDpCWPi39AWk9DH+zthMqAAAAAElFTkSuQmCC', 'base64')
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEklEQVR4nGP4z8DAwMDAxMDAAAAeBQIBxEUa4QAAAABJRU5ErkJggg==',
  'base64',
)

test('take a photo, see best matches, jump to where it goes', async ({ page }) => {
  let uploaded = false
  await page.route('https://api.brickognize.com/**', async (route) => {
    uploaded = (route.request().postDataBuffer()?.length ?? 0) > 0
    await route.fulfill({
      json: {
        listing_id: 'test',
        items: [
          { id: '99999', name: 'Brick 2 x 4 with Holes', img_url: 'https://img.test/tall.png', score: 0.5, type: 'part', external_sites: [{ name: 'bricklink', url: 'https://www.bricklink.com/v2/catalog/catalogitem.page?P=99999' }] },
          { id: '3001', name: 'Brick 2 x 4', img_url: null, score: 0.45, type: 'part', external_sites: [] },
        ],
        colors: [{ id: '5', name: 'Red', score: 0.8 }],
      },
    })
  })

  await page.route('https://img.test/**', (route) => route.fulfill({ body: TALL, contentType: 'image/png' }))
  await page.goto('/')
  await page.getByRole('button', { name: 'Add set' }).click()
  await page.getByLabel('Set number').fill('90001')
  await page.getByRole('button', { name: 'Look up' }).click()
  await page.locator('section[aria-label="Add sets"]').getByRole('button', { name: 'Add', exact: true }).click()
  await expect(page.locator('main').getByText('Harbour Lighthouse')).toBeVisible()

  await page.locator('nav').getByRole('button', { name: 'Find Piece' }).click()
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Identify a piece from a photo' }).click()
  await (await chooser).setFiles(process.env.PHOTO ? process.env.PHOTO : { name: 'piece.png', mimeType: 'image/png', buffer: PNG })

  await expect(page.getByRole('heading', { name: 'Best matches' })).toBeVisible()
  expect(uploaded).toBe(true)
  // The piece from her sets comes first even though its score is a little lower.
  const cards = page.locator('main li')
  await expect(cards.first()).toContainText('Brick 2 x 4')
  await expect(cards.first()).toContainText('4 still needed')
  await expect(cards.nth(1)).toContainText('Not in any of your sets')
  const pic = cards.nth(1).locator('img')
  await expect(pic).toHaveJSProperty('complete', true)
  const [img, box] = await Promise.all([pic.boundingBox(), pic.locator('..').boundingBox()])
  expect(img!.height).toBeLessThanOrEqual(box!.height) // whole picture inside its box
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT, fullPage: true })

  await cards.first().getByRole('button', { name: 'Where does it go?' }).click()
  await expect(page.getByRole('heading', { name: 'Brick 2 x 4' })).toBeVisible()
  await expect(page.getByText('Still needed · 1 set')).toBeVisible()
  await page.getByRole('button', { name: '+1 Found' }).click()
  await expect(page.locator('[aria-live="polite"]')).toContainText('Harbour Lighthouse (1/4)')

  // Back returns to the photo results.
  await page.getByRole('button', { name: '‹ Back' }).click()
  await expect(page.getByRole('heading', { name: 'Best matches' })).toBeVisible()
})
