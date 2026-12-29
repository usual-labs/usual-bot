/**
 * The shell in demo mode: the Work gateway's Bots in the sidebar, a chat by click and by address,
 * the other gateway, dark mode, ⌘K and the shortcut sheet, and the phone's list and Back.
 */
import { expect, type Page, test } from '@playwright/test'

const sidebar = (page: Page) => page.getByRole('complementary', { name: 'Chats' })
const row = (page: Page, name: string) => sidebar(page).getByRole('button', { name: new RegExp(`^${name}\\b`) }).first()
/** The name at the top of a chat. The line under it is part of the button's name, so the heading inside finds it. */
const nameButton = (page: Page, name: string) =>
  page
    .getByRole('main', { name })
    .getByRole('button')
    .filter({ has: page.getByRole('heading', { level: 1, name }) })
/** An item of the menu on the connection at the sidebar's foot. */
async function pickFromFooter(page: Page, gateway: string, item: string) {
  await sidebar(page)
    .getByRole('button', { name: new RegExp(`^Gateway ${gateway}\\b`) })
    .click()
  await page.getByRole('menuitem', { name: item }).click()
}
// Chromium on Linux and Windows takes Ctrl where a Mac takes ⌘.
const mod = process.platform === 'darwin' ? 'Meta' : 'Control'

test.describe('wide page', () => {
  test.use({ viewport: { width: 1280, height: 800 } })

  test('lists the Work gateway’s Bots and opens a chat', async ({ page }) => {
    await page.goto('/')
    await expect(row(page, 'Forge')).toBeVisible()
    for (const name of ['Atlas', 'Scribe', 'Ops', 'Ledger', 'Launch crew']) await expect(row(page, name)).toBeVisible()
    // Tutor is snoozed, in the folded Snoozed list.
    await expect(row(page, 'Tutor')).toHaveCount(0)
    // Hidden Bots stay out of the list.
    await expect(row(page, 'Courier')).toHaveCount(0)
    await expect(page.getByRole('heading', { name: 'Product' })).toBeVisible()

    await row(page, 'Ops').click()
    await expect(page).toHaveURL(/\/g\/demo-work\/c\/ops$/)
    await expect(page.getByRole('main', { name: 'Ops' })).toBeVisible()
    await expect(page.getByRole('heading', { level: 1, name: 'Ops' })).toBeVisible()

    // The name opens the profile beside the chat, and the address keeps it.
    await nameButton(page, 'Ops').click()
    await expect(page).toHaveURL(/\/c\/ops\/profile$/)
    await expect(page.getByRole('complementary', { name: 'Ops’s Profile' })).toBeVisible()
    await page.reload()
    await expect(page.getByRole('complementary', { name: 'Ops’s Profile' })).toBeVisible()
    await page.getByRole('button', { name: 'Close Profile' }).click()
    await expect(page).toHaveURL(/\/c\/ops$/)

    // A room opens at its own address.
    await row(page, 'Launch crew').click()
    await expect(page).toHaveURL(/\/g\/demo-work\/r\/launch$/)
    await page.goBack()
    await expect(page).toHaveURL(/\/c\/ops$/)
  })

  test('switches to the Home gateway and back', async ({ page }) => {
    await page.goto('/g/demo-work')
    await expect(row(page, 'Forge')).toBeVisible()
    const settings = page.getByRole('dialog', { name: 'Settings' })
    await pickFromFooter(page, 'Work', 'Gateways')
    await expect(page).toHaveURL(/\/settings\/gateway$/)
    await settings.getByRole('button', { name: 'Switch', exact: true }).click()
    // Settings stays, now about Home, and closing it goes to Home's chats.
    await expect(settings.getByRole('heading', { level: 3, name: 'Home' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page).toHaveURL(/\/g\/demo-home/)
    await expect(row(page, 'Pantry')).toBeVisible()
    await expect(row(page, 'Forge')).toHaveCount(0)

    await pickFromFooter(page, 'Home', 'Gateways')
    await settings.getByRole('button', { name: 'Switch', exact: true }).click()
    await expect(settings.getByRole('heading', { level: 3, name: 'Work' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(row(page, 'Forge')).toBeVisible()
    await expect(row(page, 'Pantry')).toHaveCount(0)
  })

  test('turns dark, and finds things with ⌘K and the shortcut sheet', async ({ page }) => {
    await page.goto('/g/demo-work/c/forge')
    await expect(row(page, 'Forge')).toBeVisible()

    await page.keyboard.press(`${mod}+k`)
    const palette = page.getByRole('dialog', { name: 'Search' })
    await expect(palette).toBeVisible()
    await page.keyboard.type('dark')
    await palette.getByRole('option', { name: /Theme: Dark/ }).click()
    await expect(palette).toBeHidden()
    await expect(page.locator('html')).toHaveClass(/dark/)

    // Chats come first, then messages. Launch crew's last message is Forge's, so only Scribe's chat matches.
    await page.keyboard.press(`${mod}+k`)
    await page.keyboard.type('scri')
    await expect(palette.getByRole('group', { name: 'Chats' }).getByRole('option')).toHaveCount(1)
    await expect(palette.getByRole('group', { name: 'Messages' })).toBeVisible()
    await palette.getByRole('group', { name: 'Chats' }).getByRole('option', { name: /^Scribe/ }).click()
    await expect(page).toHaveURL(/\/c\/scribe$/)

    await page.locator('body').click({ position: { x: 640, y: 400 } })
    await page.keyboard.press('Shift+?')
    const sheet = page.getByRole('dialog', { name: 'Keyboard Shortcuts' })
    await expect(sheet).toBeVisible()
    await expect(sheet.getByText('Previous chat')).toBeVisible()
    await sheet.getByRole('button', { name: 'Done' }).click()
    await expect(sheet).toBeHidden()

    // Back to light for the next run's screenshots.
    await page.keyboard.press(`${mod}+k`)
    await page.keyboard.type('theme: light')
    await page.keyboard.press('Enter')
    await expect(page.locator('html')).not.toHaveClass(/dark/)
  })

  test('collapses the sidebar to the rail, and goes from chat to chat by key', async ({ page }) => {
    await page.goto('/g/demo-work/c/forge')
    await expect(row(page, 'Forge')).toBeVisible()
    await page.keyboard.press(mod === 'Meta' ? 'Control+Meta+s' : 'Control+Alt+s')
    await expect(sidebar(page)).toHaveCSS('width', '88px')
    // Pinned first, then each section in order: Atlas, Scribe, Forge, Ops…
    await page.keyboard.press('Control+Tab')
    await expect(page).toHaveURL(/\/c\/ops$/)
    await page.keyboard.press(`${mod}+Digit1`)
    await expect(page).toHaveURL(/\/c\/atlas$/)
    // From the first, up goes round to the last: Scout, at the end of Other, as snoozed Tutor isn't in the order.
    await page.keyboard.press('Control+Shift+Tab')
    await expect(page).toHaveURL(/\/c\/scout$/)
    await page.keyboard.press(mod === 'Meta' ? 'Control+Meta+s' : 'Control+Alt+s')
    await expect(sidebar(page)).toHaveCSS('width', '280px')
  })

  test('fades the rail’s card in beside its picture, never flying in from the corner', async ({ page }) => {
    await page.goto('/g/demo-work/c/forge')
    await expect(row(page, 'Forge')).toBeVisible()
    await page.keyboard.press(mod === 'Meta' ? 'Control+Meta+s' : 'Control+Alt+s')
    await expect(sidebar(page)).toHaveCSS('width', '88px')
    await page.evaluate(() => {
      document.addEventListener('transitionrun', (event) => {
        const { dataset } = event.target as HTMLElement
        if (dataset.slot === 'rail-hover-card') document.documentElement.dataset.cardMoved = event.propertyName
      })
    })
    await page.locator('[data-contact-id="scout"]').hover()
    const card = page.locator('[data-slot="rail-hover-card"]')
    await expect(card).toBeVisible()
    await expect(card).toHaveCSS('animation-duration', '0.12s')
    await expect(page.locator('html')).not.toHaveAttribute('data-card-moved')
  })

  test('opens Settings over the chat and closes it with Esc', async ({ page }) => {
    await page.goto('/g/demo-work/c/forge')
    await pickFromFooter(page, 'Work', 'Settings')
    await expect(page).toHaveURL(/\/settings$/)
    await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page).toHaveURL(/\/c\/forge$/)
  })
})

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  test('shows the list, then a chat with Back', async ({ page }) => {
    await page.goto('/g/demo-work')
    await expect(page.getByRole('navigation', { name: 'Chat list' })).toBeVisible()
    await page.getByRole('navigation', { name: 'Chat list' }).getByRole('button', { name: /^Ops\b/ }).click()
    await expect(page).toHaveURL(/\/c\/ops$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Ops' })).toBeVisible()
    await page.getByRole('button', { name: 'Chats' }).click()
    await expect(page).toHaveURL(/\/g\/demo-work$/)
    await expect(page.getByRole('navigation', { name: 'Chat list' })).toBeVisible()
  })
})
