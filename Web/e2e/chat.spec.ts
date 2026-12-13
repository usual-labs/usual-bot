/**
 * A chat in demo mode: sending and the scripted reply, an approval, a question, queueing a message
 * behind a running reply and stopping it, replying to words picked in a room, a room's quotes,
 * files and members, a widget's frame, and the bars above a phone's message box. The demo's chats
 * answer without a gateway.
 */
import { expect, type Page, test } from '@playwright/test'

test.use({ viewport: { width: 1280, height: 800 } })

const chat = (page: Page, name: string) => page.getByRole('main', { name })
// Chromium on Linux and Windows takes Ctrl where a Mac takes ⌘.
const mod = process.platform === 'darwin' ? 'Meta' : 'Control'

test('sends a message and shows the reply as it works', async ({ page }) => {
  await page.goto('/g/demo-work/c/tutor')
  await chat(page, 'Tutor').getByRole('textbox', { name: 'Ask Tutor' }).fill('What’s on for tomorrow?')
  await page.keyboard.press('Enter')

  // The box's name says what Send does, so find it by its place.
  await expect(chat(page, 'Tutor').getByRole('textbox')).toHaveValue('')
  await expect(chat(page, 'Tutor').getByRole('article', { name: /^You, / }).last()).toContainText('What’s on for tomorrow?')
  // While it works the box steers, Send is Stop, and the working row says what it does.
  await expect(chat(page, 'Tutor').getByRole('textbox', { name: 'Tell Tutor more' })).toBeVisible()
  await expect(chat(page, 'Tutor').getByRole('button', { name: 'Stop Tutor' })).toBeVisible()

  await expect(chat(page, 'Tutor').getByText('I read the notes and ran the checks.')).toBeVisible({ timeout: 20_000 })
  await expect(chat(page, 'Tutor').getByRole('textbox', { name: 'Ask Tutor' })).toBeVisible()
  await expect(chat(page, 'Tutor').getByRole('button', { name: 'Stop Tutor' })).toHaveCount(0)
})

test('allows a command once, and the folder behind it with Return', async ({ page }) => {
  await page.goto('/g/demo-work/c/forge')
  const card = chat(page, 'Forge').getByRole('region', { name: /^Forge wants to run a command/ })
  await expect(card.getByRole('heading', { name: 'Forge wants to run a command' })).toBeVisible()
  await expect(card.getByRole('button', { name: 'Don’t allow' })).toBeVisible()
  await card.getByRole('button', { name: 'Allow once' }).click()
  await expect(card).toHaveCount(0)
  // The empty message box's Return allows the next card once.
  const folder = chat(page, 'Forge').getByRole('region', { name: /^Forge wants to read and change a folder/ })
  await expect(folder).toBeVisible()
  await chat(page, 'Forge').getByRole('textbox', { name: 'Answer the card above' }).press('Enter')
  await expect(folder).toHaveCount(0)
})

test('answers a question with one of its choices', async ({ page }) => {
  await page.goto('/g/demo-work/c/scribe')
  const card = chat(page, 'Scribe').getByRole('region', { name: 'Scribe has a question' })
  await expect(card.getByRole('heading', { name: 'Which headline should lead the launch post?' })).toBeVisible()
  // While it asks, the box answers it.
  await expect(chat(page, 'Scribe').getByRole('textbox', { name: 'Answer Scribe' })).toBeVisible()
  await card.getByRole('button', { name: 'Search that keeps up' }).click()
  await expect(card).toHaveCount(0)
  await expect(chat(page, 'Scribe').getByRole('article', { name: /^You, / }).last()).toContainText('Search that keeps up')
  await expect(chat(page, 'Scribe').getByRole('textbox', { name: 'Ask Scribe' })).toBeVisible()
})

test('queues a message behind a reply, and Stop holds it until Resume', async ({ page }) => {
  await page.goto('/g/demo-work/c/tutor')
  const main = chat(page, 'Tutor')
  await main.getByRole('textbox', { name: 'Ask Tutor' }).fill('Plan the next lesson')
  await page.keyboard.press('Enter')
  const steer = main.getByRole('textbox', { name: 'Tell Tutor more' })
  await expect(steer).toBeVisible()

  // ⌥Return queues instead of steering.
  await steer.fill('Then quiz me on it')
  await page.keyboard.press('Alt+Enter')
  const queue = main.getByRole('region', { name: 'Queued messages' })
  await expect(queue.getByRole('heading', { name: /^Queued\./ })).toBeVisible()
  await expect(queue.getByRole('listitem')).toHaveText(/Then quiz me on it/)
  await expect(queue.getByRole('button', { name: 'Send Now' })).toBeVisible()

  // ⌘. stops the reply and holds what was queued.
  await page.keyboard.press(`${mod}+Period`)
  await expect(main.getByText('Stopped', { exact: true })).toBeVisible()
  await expect(queue.getByRole('heading', { name: /^Held\./ })).toBeVisible()
  await expect(main.getByRole('textbox', { name: 'Ask Tutor' })).toBeVisible()

  // Resume sends it, and the queue goes.
  await queue.getByRole('button', { name: 'Resume the held messages' }).click()
  await expect(queue).toHaveCount(0)
  await expect(main.getByRole('article', { name: /^You, / }).last()).toContainText('Then quiz me on it')
  await main.getByRole('button', { name: 'Stop Tutor' }).click()
  await expect(main.getByRole('button', { name: 'Stop Tutor' })).toHaveCount(0)
})

test('replies to words picked in a room member’s message', async ({ page }) => {
  await page.goto('/g/demo-work/r/launch')
  const room = chat(page, 'Launch crew')
  const forge = room.getByRole('article', { name: /^Forge, / }).first()
  // Three clicks pick the paragraph; ⌃⌘L quotes it, addressed to the member who wrote it.
  await forge.locator('p').first().click({ clickCount: 3 })
  await page.keyboard.press(process.platform === 'darwin' ? 'Control+Meta+l' : 'Control+Alt+l')
  const quotes = room.getByRole('group', { name: 'Quotes in your message' })
  await expect(quotes.getByRole('button', { name: 'Don’t reply to Forge' })).toBeVisible()
  await expect(room.getByRole('textbox')).toBeFocused()
})

test('quotes a late reply in a room, shows its files, and changes its members', async ({ page }) => {
  await page.goto('/g/demo-work/r/launch/info')
  const room = chat(page, 'Launch crew')
  await expect(room.getByRole('button', { name: 'Answering You: Launch is Thursday. What’s left?' })).toBeVisible()
  await expect(room.getByRole('button', { name: 'Image launch-hero.png' })).toBeVisible()
  await expect(room.getByRole('button', { name: 'File launch-checklist.md' })).toBeVisible()
  // Forge's ask in the room comes first: members change once nothing waits.
  await room.getByRole('button', { name: 'Allow once' }).click()
  await expect(room.getByRole('button', { name: 'Allow once' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Change Members…' }).click()
  const sheet = page.getByRole('dialog', { name: 'Change Members' })
  await sheet.getByRole('checkbox', { name: /Ops/ }).click()
  await sheet.getByRole('button', { name: 'Save' }).click()
  await expect(sheet).toBeHidden()
  await expect(room.getByText('Ops joined the room')).toBeVisible()
})

test('opens a room’s picture in the picture viewer and its file beside the room, from the demo’s own copies', async ({ page }) => {
  await page.goto('/g/demo-work/r/launch')
  const room = chat(page, 'Launch crew')
  await room.getByRole('button', { name: 'Image launch-hero.png' }).click()
  const viewer = page.getByRole('dialog', { name: 'launch-hero.png' })
  await expect(viewer.getByRole('img')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(viewer).toBeHidden()

  await expect(room.getByRole('button', { name: 'File launch-checklist.md' })).toHaveAccessibleDescription('Open launch-checklist.md')
  await room.getByRole('button', { name: 'File launch-checklist.md' }).click()
  const file = page.getByRole('region', { name: 'launch-checklist.md' })
  await expect(file.getByText('Migration on staging')).toBeVisible()
  await expect(file.getByRole('alert')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(file).toBeHidden()
})

test('runs a widget in one frame, and makes it again when its page leaves', async ({ page }) => {
  let frames = 0
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/widget-frame') frames += 1
  })
  await page.goto('/g/demo-work/c/ops')
  const widget = page.frameLocator('iframe[title="Widget disk.html"]')
  await expect(widget.getByText('web-1')).toBeVisible()
  // Writing the widget into its frame loads the frame again; that isn't the page leaving.
  const settled = frames
  await page.waitForTimeout(3000)
  expect(frames).toBe(settled)

  // A page that leaves for another can't have the widget's port: the frame is made again.
  const frame = page.frames().find((each) => each.url().endsWith('/api/widget-frame'))
  if (!frame) throw new Error('No widget frame')
  await frame.evaluate(() => {
    location.href = 'about:blank'
  })
  await expect.poll(() => frames).toBeGreaterThan(settled)
  await expect(widget.getByText('web-1')).toBeVisible()
})

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })

  test('leads the strip above the box with a bar that shows, and opens the rest', async ({ page }) => {
    await page.goto('/g/demo-work/c/forge')
    const main = chat(page, 'Forge')
    // A bar with nothing to show (the computer card, the allowed line) takes no place in the strip.
    await expect(main.getByText('Working in the background')).toBeVisible()
    const more = main.getByRole('button', { name: /^\d+ more$/ })
    await more.click()
    await expect(main.getByRole('button', { name: 'Show fewer' })).toBeVisible()
  })
})

test('keeps the line being read in place while Find’s bar opens and closes', async ({ page }) => {
  await page.goto('/g/demo-work/c/ops')
  const log = chat(page, 'Ops').getByRole('log')
  // The long chat before the last messages loads after them.
  await expect.poll(() => log.evaluate((box) => box.scrollHeight > box.clientHeight * 2)).toBe(true)
  // Scrolled up as a reader does, so the chat no longer keeps to its end; again if the long chat
  // arrived meanwhile and took it back down.
  await log.hover()
  await expect(async () => {
    await page.mouse.wheel(0, -1500)
    expect(await log.evaluate((box) => box.scrollHeight - box.clientHeight - box.scrollTop)).toBeGreaterThan(1000)
  }).toPass()
  // A wheel's scroll goes on after the event: measure once it has stopped.
  let last = -1
  await expect
    .poll(async () => {
      const top = await log.evaluate((box) => box.scrollTop)
      const still = top === last
      last = top
      return still
    }, { intervals: [200] })
    .toBe(true)
  // A row partway down, measured again by its ID.
  const id = await log.evaluate((box) => {
    const top = box.getBoundingClientRect().top
    return [...box.querySelectorAll<HTMLElement>('[data-row-id]')].find((each) => each.getBoundingClientRect().top > top + 200)?.dataset.rowId
  })
  expect(id).toBeTruthy()
  const row = log.locator(`[data-row-id="${id}"]`)
  const rowTop = async () => Math.round((await row.boundingBox())?.y ?? -1)
  const before = await rowTop()

  await page.keyboard.press(`${mod}+Alt+f`)
  const field = page.getByRole('textbox', { name: 'Find in this chat' })
  await expect(field).toBeVisible()
  expect(await rowTop()).toBe(before)

  await page.keyboard.press('Escape')
  await expect(field).toBeHidden()
  expect(await rowTop()).toBe(before)
})
