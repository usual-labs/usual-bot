/** A reply's table expanded, in demo mode: what only a real browser lays out. */
import { expect, test } from '@playwright/test'

test.use({ viewport: { width: 1280, height: 800 } })

test('an expanded table is as large as its rows, zooms, and closes with a click beside it', async ({ page }) => {
  await page.goto('/g/demo-work/c/atlas')
  await page.getByRole('button', { name: 'Expand', exact: true }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Table' })
  const table = dialog.getByRole('table')
  const zoomIn = dialog.getByRole('button', { name: 'Zoom In' })
  await expect(table).toBeVisible()
  const sheet = (await dialog.getByRole('region', { name: 'Table' }).boundingBox())!
  expect(sheet.height).toBeLessThan(400)

  const size = () => table.locator('td').first().evaluate((cell) => parseFloat(getComputedStyle(cell).fontSize))
  const [before, button] = [await size(), await zoomIn.boundingBox()]
  await zoomIn.click()
  await expect.poll(size).toBeGreaterThan(before)
  expect(await zoomIn.boundingBox()).toEqual(button)

  await page.mouse.click(sheet.x + sheet.width / 2, sheet.y - 40)
  await expect(dialog).toBeHidden()
})
