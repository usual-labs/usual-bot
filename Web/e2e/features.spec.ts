/**
 * The rest of the app in demo mode: a Bot's profile and routines, every Bot's routines and the
 * Inbox, making a room, searching messages, Settings' appearance, and the phone's Back through a
 * profile page.
 */
import { expect, type Page, test } from '@playwright/test'

const chat = (page: Page, name: string) => page.getByRole('main', { name })
const sidebar = (page: Page) => page.getByRole('complementary', { name: 'Chats' })
// Chromium on Linux and Windows takes Ctrl where a Mac takes ⌘.
const mod = process.platform === 'darwin' ? 'Meta' : 'Control'
const appKey = mod === 'Meta' ? 'Control+Meta' : 'Control+Alt'

/** Whether one of the list's rows crosses its bottom edge, with a good part of it showing: a sliver under the fade reads as nothing. */
const crossesBottom = (box: Element) => {
  const bottom = box.getBoundingClientRect().bottom
  return [...box.querySelectorAll('[cmdk-item], [role="option"]')].some((row) => {
    const rect = row.getBoundingClientRect()
    return rect.top < bottom - rect.height / 3 && rect.bottom > bottom + 4
  })
}

test.describe('wide page', () => {
  test.use({ viewport: { width: 1280, height: 800 } })

  test('opens a Bot’s profile, its routines and one routine', async ({ page }) => {
    await page.goto('/g/demo-work/c/ops')
    // Keys work once the page has drawn the chat.
    await expect(page.getByRole('heading', { level: 1, name: 'Ops' })).toBeVisible()
    await page.keyboard.press(`${appKey}+i`)
    const profile = page.getByRole('complementary', { name: 'Ops’s Profile' })
    await expect(profile.getByRole('heading', { level: 2, name: 'Ops' })).toBeVisible()
    await expect(page).toHaveURL(/\/c\/ops\/profile$/)
    await expect(profile.getByRole('region', { name: 'Next Up' })).toBeVisible()

    await profile.getByRole('button', { name: /^Routines\b/ }).click()
    await expect(page).toHaveURL(/\/c\/ops\/profile\/routines$/)
    await expect(profile.getByRole('heading', { level: 2, name: 'Routines' })).toBeVisible()
    const backups = profile.getByRole('button', { name: /^Verify last night’s backups/ })
    await expect(backups).toContainText('Last run failed')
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
    await expect(page).toHaveURL(/\/c\/ops\/profile$/)
    await profile.getByRole('button', { name: /^Routines\b/ }).click()
    await profile.getByRole('button', { name: 'Back to Ops' }).click()
    await expect(page).toHaveURL(/\/c\/ops\/profile$/)
    await profile.getByRole('button', { name: 'Close Profile' }).click()
    await expect(page).toHaveURL(/\/c\/ops$/)
  })

  test('shows every Bot’s routines, their week and the Inbox, and replies to a result', async ({ page }) => {
    await page.goto('/g/demo-work/c/ops')
    const footer = sidebar(page)
    await footer.getByRole('button', { name: 'Routines' }).click()
    await expect(page).toHaveURL(/\/g\/demo-work\/routines$/)
    const routines = page.getByRole('main', { name: 'Routines' })
    await expect(routines.getByText('2 routines went wrong last time.', { exact: false })).toBeVisible()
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
    await footer.getByRole('button', { name: /^Ops\b/ }).click()
    await expect(page).toHaveURL(/\/c\/ops$/)
  })

  test('makes a room and opens it', async ({ page }) => {
    await page.goto('/g/demo-work')
    await expect(sidebar(page).getByRole('button', { name: /^Forge\b/ })).toBeVisible()
    await page.keyboard.press(`${appKey}+Shift+n`)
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

  test('fades the ⌘K list’s edge while it holds more rows', async ({ page }) => {
    await page.goto('/g/demo-work/c/tutor')
    await expect(sidebar(page).getByRole('button', { name: /^Forge\b/ })).toBeVisible()
    await page.keyboard.press(`${mod}+k`)
    await page.keyboard.type('s')
    const list = page.getByRole('dialog', { name: 'Search' }).getByRole('listbox')
    const frame = list.locator('xpath=..')
    await expect(list.getByRole('option').first()).toBeVisible()
    expect(await list.evaluate((box) => box.scrollHeight > box.clientHeight)).toBe(true)
    // It ends partway through a row, so the fade has a row to fade.
    await expect.poll(() => list.evaluate(crossesBottom)).toBe(true)
    await expect(frame).toHaveAttribute('data-more-after')
    await expect(frame).not.toHaveAttribute('data-more-before')

    // Again if the messages that match arrive after it got to the end.
    await expect(async () => {
      await list.evaluate((box) => (box.scrollTop = box.scrollHeight))
      await expect(frame).toHaveAttribute('data-more-before', '', { timeout: 500 })
      await expect(frame).not.toHaveAttribute('data-more-after', { timeout: 500 })
    }).toPass()
  })

  test('ends the / menu partway through a row while it holds more', async ({ page }) => {
    await page.goto('/g/demo-work/c/tutor')
    await chat(page, 'Tutor').getByRole('textbox', { name: 'Ask Tutor' }).fill('/')
    const list = page.getByRole('listbox', { name: 'Skills and commands' })
    await expect(list.getByRole('option').first()).toBeVisible()
    expect(await list.evaluate((box) => box.scrollHeight > box.clientHeight)).toBe(true)
    await expect.poll(() => list.evaluate(crossesBottom)).toBe(true)
  })

  test('switches the appearance in Settings', async ({ page }) => {
    await page.goto('/g/demo-work/c/forge')
    await expect(page.getByRole('heading', { level: 1, name: 'Forge' })).toBeVisible()
    await page.keyboard.press(`${appKey}+Comma`)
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
    await page.keyboard.press(`${appKey}+Slash`)
    const sheet = page.getByRole('dialog', { name: 'Keyboard Shortcuts' })
    await expect(sheet).toBeVisible()
    for (const name of ['Essentials', 'Chat', 'Navigation', 'Window']) await expect(sheet.getByRole('region', { name })).toBeVisible()
    await expect(sheet.getByRole('term').filter({ hasText: /^Stop the reply$/ })).toBeVisible()
    // Only keys that do something on the web: the ⌥Space panel isn't here.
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

    await page.getByRole('main', { name: 'Ops' }).getByRole('button', { name: 'Ops', exact: true }).click()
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
