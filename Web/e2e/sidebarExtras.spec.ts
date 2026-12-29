/**
 * The sidebar's Waiting on you, Snoozed list, Unread filter, and sections moved by dragging, in demo mode.
 */
import { expect, type Page, test } from '@playwright/test'

const sidebar = (page: Page) => page.getByRole('complementary', { name: 'Chats' })
const row = (page: Page, name: string) => sidebar(page).getByRole('button', { name: new RegExp(`^${name}\\b`) }).first()

test.use({ viewport: { width: 1280, height: 800 } })

test('answers an approval from Waiting on you', async ({ page }) => {
  await page.goto('/g/demo-work/c/ops')
  await sidebar(page).getByRole('button', { name: /^Waiting on you, \d+ waiting$/ }).click()
  const sheet = page.getByRole('dialog', { name: 'Waiting on you' })
  await expect(sheet.getByText('Forge wants to run a command')).toBeVisible()
  // Forge's command comes first; the folder behind it and its ask in Launch crew follow.
  await sheet.getByRole('button', { name: 'Allow once' }).first().click()
  await expect(sheet.getByText('Forge wants to run a command')).toHaveCount(0)
  await sheet.getByRole('button', { name: 'Done' }).click()
  await expect(sheet).toHaveCount(0)
})

test('unfolds the Snoozed list, and opens a chat in it', async ({ page }) => {
  await page.goto('/g/demo-work/c/ops')
  await sidebar(page).getByRole('button', { name: /^Snoozed, / }).click()
  await row(page, 'Tutor').click()
  await expect(page).toHaveURL(/\/c\/tutor$/)
})

test('keeps only unread chats with the Unread filter', async ({ page }) => {
  await page.goto('/g/demo-work/c/ops')
  await sidebar(page).getByRole('button', { name: 'Filter' }).click()
  await page.getByRole('menuitemcheckbox', { name: 'Unread Only' }).or(page.getByRole('menuitem', { name: 'Unread Only' })).click()
  // Atlas has an unread reply, Ledger a mark, and Launch crew waits on you; Ops is open, so it stays.
  await expect(row(page, 'Atlas')).toBeVisible()
  await expect(row(page, 'Ledger')).toBeVisible()
  await expect(row(page, 'Launch crew')).toBeVisible()
  await expect(row(page, 'Courier')).toHaveCount(0)
})

test('moves a section by dragging its heading', async ({ page }) => {
  await page.goto('/g/demo-work/c/ops')
  const headings = sidebar(page).getByRole('button', { name: /^(Product|Back office), / })
  await expect(headings).toHaveText(['Product', 'Back office'])
  const [to, from] = [(await headings.first().boundingBox())!, (await headings.last().boundingBox())!]
  await page.mouse.move(from.x + 40, from.y + 15)
  await page.mouse.down()
  await page.mouse.move(to.x + 60, to.y + 5, { steps: 5 })
  await expect(page.locator('[data-slot="section-gap"]')).toBeVisible()
  await page.mouse.up()
  await expect(headings).toHaveText(['Back office', 'Product'])
  // The drag's own click doesn't fold it.
  await expect(headings.first()).toHaveAttribute('aria-expanded', 'true')
})
