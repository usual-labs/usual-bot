/**
 * The rest of the app in demo mode: a Bot's profile and routines, every Bot's routines and the
 * Inbox, making a room, searching messages, Settings' appearance, and the phone's Back through a
 * profile page.
 */
import { expect, type Locator, type Page, test } from '@playwright/test'

const sidebar = (page: Page) => page.getByRole('complementary', { name: 'Chats' })
/** The name at the top of a chat. The line under it is part of the button's name, so the heading inside finds it. */
const nameButton = (page: Page, name: string) =>
  page
    .getByRole('main', { name })
    .getByRole('button')
    .filter({ has: page.getByRole('heading', { level: 1, name }) })
// Chromium on Linux and Windows takes Ctrl where a Mac takes ⌘.
const mod = process.platform === 'darwin' ? 'Meta' : 'Control'

test.describe('wide page', () => {
  test.use({ viewport: { width: 1280, height: 800 } })

  test('opens a Bot’s profile, its routines and one routine', async ({ page }) => {
    await page.goto('/g/demo-work/c/ops')
    // Keys work once the page has drawn the chat.
    await expect(page.getByRole('heading', { level: 1, name: 'Ops' })).toBeVisible()
    await page.keyboard.press(`${mod}+i`)
    // A tab of the side pane, so the address stays the chat's.
    const profile = page.getByRole('tabpanel', { name: 'Profile' })
    await expect(profile.getByRole('heading', { level: 2, name: 'Ops' })).toBeVisible()
    await expect(page).toHaveURL(/\/c\/ops$/)
    await expect(profile.getByRole('region', { name: 'Next Up' })).toBeVisible()

    await profile.getByRole('button', { name: /^Routines\b/ }).click()
    await expect(profile.getByRole('heading', { level: 2, name: 'Routines' })).toBeVisible()
    const backups = profile.getByRole('button', { name: 'Open Verify last night’s backups' })
    await expect(profile.getByText('Last run failed')).toBeVisible()
    // The arrow opens it and the switch turns it on or off: the words between do nothing, and look it.
    const cursor = (place: Locator) => place.evaluate((element) => getComputedStyle(element).cursor)
    expect(await cursor(backups)).toBe('pointer')
    expect(await cursor(profile.getByRole('switch', { name: 'Verify last night’s backups' }))).toBe('pointer')
    expect(await cursor(profile.getByText('Verify last night’s backups', { exact: true }))).not.toBe('pointer')
    await expect(profile.getByRole('switch', { name: 'Renew staging certificates' })).not.toBeChecked()

    // A routine opens as a sheet with its runs; Esc closes it.
    await backups.click()
    const detail = page.getByRole('dialog', { name: 'Verify last night’s backups' })
    await expect(detail.getByRole('button', { name: 'Run Now' })).toBeVisible()
    await expect(detail.getByRole('heading', { name: 'Runs' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(detail).toBeHidden()
    // Focus is back on the routine; Esc again goes back a page in the profile, as ⌘[ does on the Mac.
    await expect(backups).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(profile.getByRole('heading', { level: 2, name: 'Ops' })).toBeVisible()
    await profile.getByRole('button', { name: /^Routines\b/ }).click()
    await profile.getByRole('button', { name: 'Back to Ops' }).click()
    await expect(profile.getByRole('heading', { level: 2, name: 'Ops' })).toBeVisible()
    await page.getByRole('button', { name: 'Close Profile' }).click()
    await expect(profile).toHaveCount(0)
  })

  test('opens a file from a Bot’s Space as a tab, and drags the pane wider', async ({ page }) => {
    await page.goto('/g/demo-work/c/ops')
    const chat = page.getByRole('main', { name: 'Ops' })
    await chat.getByRole('button', { name: 'Show Side Pane' }).click()
    const pane = page.getByRole('complementary', { name: 'Side Pane' })
    await pane.getByRole('tabpanel', { name: 'Space' }).getByRole('button', { name: /^File, / }).first().click()
    await expect(pane.getByRole('tab')).toHaveCount(2)
    await expect(pane.getByRole('tab').last()).toHaveAttribute('aria-selected', 'true')

    const before = (await pane.boundingBox())!
    await page.mouse.move(before.x, 400)
    await page.mouse.down()
    await page.mouse.move(before.x + 60, 400, { steps: 4 })
    await page.mouse.up()
    await expect.poll(async () => Math.round((await pane.boundingBox())!.width)).toBe(Math.round(before.width) - 60)
    // The tabs wait while it's away, and another Bot's pane is as wide.
    await chat.getByRole('button', { name: 'Hide Side Pane' }).click()
    await expect(pane).toHaveCount(0)
    await chat.getByRole('button', { name: 'Show Side Pane' }).click()
    await expect(pane.getByRole('tab')).toHaveCount(2)
    await page.goto('/g/demo-work/c/atlas/profile')
    await expect(pane.getByRole('tabpanel', { name: 'Profile' })).toBeVisible()
    expect(Math.round((await pane.boundingBox())!.width)).toBe(Math.round(before.width) - 60)
  })

  test('shows every Bot’s routines, their week and the Inbox, and replies to a result', async ({ page }) => {
    await page.goto('/g/demo-work/c/ops')
    await sidebar(page).getByRole('button', { name: /^Gateway Work/ }).click()
    await page.getByRole('menuitem', { name: 'Routines' }).click()
    await expect(page).toHaveURL(/\/g\/demo-work\/routines$/)
    const routines = page.getByRole('main', { name: 'Routines' })
    await expect(routines.getByText('2 routines went wrong last time, marked in red.')).toBeVisible()
    await expect(routines.getByRole('heading', { level: 2, name: 'Ops' })).toBeVisible()
    await expect(routines.getByRole('heading', { level: 2, name: 'Atlas' })).toBeVisible()

    await routines.getByRole('radio', { name: 'Week' }).click()
    await expect(routines.getByRole('heading', { name: 'Today' })).toBeVisible()
    await expect(routines.getByText('Paused routines aren’t shown.', { exact: false })).toBeVisible()

    await routines.getByRole('radio', { name: 'Inbox, 1 unread' }).click()
    await routines.getByRole('button', { name: /^Unread\. New papers on vector search, from Atlas/ }).click()
    const result = page.getByRole('dialog', { name: 'New papers on vector search' })
    await expect(result.getByText('Faster HNSW rebuilds')).toBeVisible()
    await result.getByRole('textbox', { name: 'Reply' }).fill('Tell me more about the first')
    await result.getByRole('button', { name: 'Send' }).click()
    await expect(result.getByText('Picking this up from the run.', { exact: false })).toBeVisible()
    await result.getByRole('button', { name: 'Done' }).click()
    await expect(routines.getByRole('radio', { name: 'Inbox' })).toBeVisible()

    // The chat in the sidebar leaves the page.
    await sidebar(page).getByRole('button', { name: /^Ops\b/ }).click()
    await expect(page).toHaveURL(/\/c\/ops$/)
  })

  test('shows every Bot’s routines in a calendar, and the Inbox, and replies to a result', async ({ page }) => {
    await page.addInitScript(() => window.localStorage.setItem('usualbot.labs.routineCalendar', 'on'))
    await page.goto('/g/demo-work/c/ops')
    await sidebar(page).getByRole('button', { name: /^Gateway Work/ }).click()
    await page.getByRole('menuitem', { name: 'Routines' }).click()
    await expect(page).toHaveURL(/\/g\/demo-work\/routines$/)
    const routines = page.getByRole('main', { name: 'Routines' })
    await expect(routines.getByText('2 routines went wrong last time.')).toBeVisible()
    await expect(routines.getByRole('heading', { name: 'Today' })).toBeVisible()
    await expect(routines.getByRole('group', { name: 'All day' }).getByRole('button', { name: /^Watch the deploy queue, Ops/ })).toBeVisible()
    await expect(routines.getByRole('region', { name: /^Paused/ }).getByText('Renew staging certificates')).toBeVisible()

    await routines.getByRole('radio', { name: 'Inbox, 1 unread' }).click()
    await routines.getByRole('button', { name: /^Unread\. New papers on vector search, from Atlas/ }).click()
    const result = routines.getByRole('region', { name: 'New papers on vector search' })
    await expect(result.getByText('Faster HNSW rebuilds')).toBeVisible()
    await result.getByRole('textbox', { name: 'Reply' }).fill('Tell me more about the first')
    await result.getByRole('button', { name: 'Send' }).click()
    await expect(result.getByText('Picking this up from the run.', { exact: false })).toBeVisible()
    await expect(routines.getByRole('radio', { name: 'Inbox' })).toBeVisible()

    // The chat in the sidebar leaves the page.
    await sidebar(page).getByRole('button', { name: /^Ops\b/ }).click()
    await expect(page).toHaveURL(/\/c\/ops$/)
  })

  test('makes a room and opens it', async ({ page }) => {
    await page.goto('/g/demo-work')
    await expect(sidebar(page).getByRole('button', { name: /^Forge\b/ })).toBeVisible()
    await page.keyboard.press(`${mod}+Shift+n`)
    const dialog = page.getByRole('dialog', { name: 'New Room' })
    await expect(dialog).toBeVisible()
    await expect(dialog.getByRole('button', { name: 'Create' })).toBeDisabled()
    await dialog.getByRole('checkbox', { name: 'Atlas' }).click()
    await dialog.getByRole('checkbox', { name: 'Tutor' }).click()
    await dialog.getByRole('button', { name: 'Create' }).click()
    await expect(dialog).toBeHidden()

    // A blank name becomes its members' names, and the room opens.
    await expect(page).toHaveURL(/\/g\/demo-work\/r\//)
    await expect(page.getByRole('heading', { level: 1, name: 'Atlas & Tutor' })).toBeVisible()
    await expect(sidebar(page).getByRole('button', { name: /^Atlas & Tutor\b/ })).toBeVisible()
    await expect(page.getByRole('textbox', { name: 'Ask everyone, or @ one Bot' })).toBeVisible()
  })

  test('finds a message with ⌘K and opens the chat at it', async ({ page }) => {
    await page.goto('/g/demo-work/c/tutor')
    await expect(sidebar(page).getByRole('button', { name: /^Forge\b/ })).toBeVisible()
    await page.keyboard.press(`${mod}+k`)
    const palette = page.getByRole('dialog', { name: 'Search' })
    await page.keyboard.type('backfills')
    const messages = palette.getByRole('group', { name: 'Messages' })
    const hit = messages.getByRole('option', { name: /^Forge, message: .*backfills it in batches/ })
    await expect(hit).toBeVisible()
    await hit.click()
    await expect(palette).toBeHidden()
    await expect(page).toHaveURL(/\/c\/forge$/)
    await expect(page.getByRole('main', { name: 'Forge' }).getByText(/backfills it in batches of 5,000/)).toBeInViewport()

    // Nothing matches: the palette says so.
    await page.keyboard.press(`${mod}+k`)
    await page.keyboard.type('zzqx')
    await expect(palette.getByText('No chats, messages or actions match “zzqx”')).toBeVisible()
  })

  test('switches the appearance in Settings', async ({ page }) => {
    await page.goto('/g/demo-work/c/forge')
    await expect(page.getByRole('heading', { level: 1, name: 'Forge' })).toBeVisible()
    await page.keyboard.press(`${mod}+Comma`)
    const settings = page.getByRole('dialog', { name: 'Settings' })
    await expect(settings.getByRole('tab', { name: 'General', selected: true })).toBeVisible()
    await settings.getByRole('combobox', { name: 'Theme' }).click()
    await page.getByRole('option', { name: 'Dark' }).click()
    await expect(page.locator('html')).toHaveClass(/dark/)
    await settings.getByRole('combobox', { name: 'Theme' }).click()
    await page.getByRole('option', { name: 'Light' }).click()
    await expect(page.locator('html')).not.toHaveClass(/dark/)

    // Each tab has its own address.
    await settings.getByRole('tab', { name: 'Gateway' }).click()
    await expect(page).toHaveURL(/\/settings\/gateway$/)
    await expect(settings.getByRole('tab', { name: 'Gateway', selected: true })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page).toHaveURL(/\/c\/forge$/)
  })

  test('lists the keys in the shortcut sheet', async ({ page }) => {
    await page.goto('/g/demo-work/c/forge')
    await expect(page.getByRole('heading', { level: 1, name: 'Forge' })).toBeVisible()
    await page.keyboard.press(`${mod}+Slash`)
    const sheet = page.getByRole('dialog', { name: 'Keyboard Shortcuts' })
    await expect(sheet).toBeVisible()
    for (const name of ['Essentials', 'Chat', 'Navigation', 'Window']) await expect(sheet.getByRole('region', { name })).toBeVisible()
    await expect(sheet.getByRole('term').filter({ hasText: /^Stop the reply$/ })).toBeVisible()
    // Only keys that work without the Mac app: the ⌥Space panel isn't here.
    await expect(sheet.getByText(/Quick message/i)).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(sheet).toBeHidden()
  })
})

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  test('goes back from a profile page to the profile, the chat and the list', async ({ page }) => {
    await page.goto('/g/demo-work')
    const list = page.getByRole('navigation', { name: 'Chat list' })
    await list.getByRole('button', { name: /^Ops\b/ }).click()
    await expect(page).toHaveURL(/\/c\/ops$/)

    await nameButton(page, 'Ops').click()
    const profile = page.getByRole('region', { name: 'Ops’s Profile' })
    await expect(profile.getByRole('heading', { level: 2, name: 'Ops' })).toBeVisible()
    await profile.getByRole('button', { name: /^Routines\b/ }).click()
    await expect(page).toHaveURL(/\/profile\/routines$/)

    // One Back on each page: the page's goes to the profile, the profile's to the chat.
    await expect(profile.getByRole('button', { name: /^Back to/ })).toHaveCount(1)
    await profile.getByRole('button', { name: 'Back to Ops’s Profile', exact: true }).click()
    await expect(page).toHaveURL(/\/c\/ops\/profile$/)
    await expect(profile.getByRole('heading', { level: 2, name: 'Ops' })).toBeVisible()
    await expect(profile.getByRole('button', { name: /^Back to/ })).toHaveCount(1)
    await profile.getByRole('button', { name: 'Back to Ops', exact: true }).click()
    await expect(page).toHaveURL(/\/c\/ops$/)
    await page.getByRole('button', { name: 'Chats' }).click()
    await expect(page).toHaveURL(/\/g\/demo-work$/)
    await expect(list).toBeVisible()
  })

  test('opens every Bot’s routines from the list, and goes back', async ({ page }) => {
    await page.goto('/g/demo-work')
    await page.getByRole('button', { name: 'Routines' }).click()
    await expect(page).toHaveURL(/\/g\/demo-work\/routines$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Routines' })).toBeVisible()
    await page.getByRole('button', { name: 'Chats' }).click()
    await expect(page).toHaveURL(/\/g\/demo-work$/)
    await expect(page.getByRole('navigation', { name: 'Chat list' })).toBeVisible()
  })

  test('searches from the list', async ({ page }) => {
    await page.goto('/g/demo-work')
    await page.getByRole('searchbox').fill('backfills')
    await expect(page.getByRole('button', { name: /^Forge, message: / }).first()).toBeVisible()
  })
})
