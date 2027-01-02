/**
 * More ways to send, in demo mode: a long paste goes as a file, and ⌘Z puts it back; a voice note
 * goes with what the Bot's speech-to-text heard. The paste is dispatched as an event, so the test
 * never touches the system clipboard, and the microphone and screen are Chromium's fake ones.
 */
import { expect, type Page, test } from '@playwright/test'

test.use({
  viewport: { width: 1280, height: 800 },
  // Chromium's own fake microphone and an allowed prompt: nothing real is recorded.
  launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--auto-select-desktop-capture-source=Entire screen'] },
  permissions: ['microphone']
})

const chat = (page: Page, name: string) => page.getByRole('main', { name })
const mod = process.platform === 'darwin' ? 'Meta' : 'Control'

/** Pastes `text` into the focused field as a browser would hand it over. */
async function paste(page: Page, text: string) {
  await page.evaluate((words) => {
    const data = new DataTransfer()
    data.setData('text/plain', words)
    document.activeElement?.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  }, text)
}

test('a long paste goes as a file, and undo puts it back', async ({ page }) => {
  await page.goto('/g/demo-work/c/tutor')
  const main = chat(page, 'Tutor')
  const box = main.getByRole('textbox', { name: 'Ask Tutor' })
  await box.fill('Why did it fail?')
  const log = Array.from({ length: 46 }, (_, line) => `line ${line + 1}`).join('\n')
  await paste(page, log)

  const chip = main.getByRole('button', { name: /^Pasted text, 46 lines, .*: line 1$/ })
  await expect(chip).toBeVisible()
  await expect(box).toHaveValue('Why did it fail?')

  await page.keyboard.press(`${mod}+z`)
  await expect(chip).toHaveCount(0)
  await expect(box).toHaveValue(`Why did it fail?${log}`)
})

test('a pasted file opens to change or put back in the message', async ({ page }) => {
  await page.goto('/g/demo-work/c/tutor')
  const main = chat(page, 'Tutor')
  const box = main.getByRole('textbox', { name: 'Ask Tutor' })
  await box.focus()
  await paste(page, 'x'.repeat(3_200))
  await main.getByRole('button', { name: /^Pasted text, 1 line,/ }).click()

  const dialog = page.getByRole('dialog', { name: 'Pasted Text' })
  await dialog.getByRole('textbox', { name: 'Pasted text' }).fill('short now')
  await dialog.getByRole('button', { name: 'Put Back in Message' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(box).toHaveValue('short now')
  await expect(main.getByRole('list', { name: 'Files to send' })).toHaveCount(0)
})

test('a log pasted earlier shows as pasted text', async ({ page }) => {
  await page.goto('/g/demo-work/c/forge')
  await expect(chat(page, 'Forge').getByRole('button', { name: /^Pasted text/ })).toBeVisible()
})

test.describe('voice notes', () => {
  test('records a note from the mic’s menu, plays it while paused, and sends it alone with its transcript', async ({ page }) => {
    await page.goto('/g/demo-work/c/tutor')
    const main = chat(page, 'Tutor')
    await main.getByRole('textbox', { name: 'Ask Tutor' }).fill('Still writing this')
    await main.getByRole('button', { name: /^Dictate/ }).click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Record Voice Note' }).click()
    await expect(main.getByRole('status', { name: /^Recording a voice note, / })).toBeVisible()
    await page.waitForTimeout(1_500)
    await page.keyboard.press('Escape')
    await expect(main.getByRole('status', { name: /^Voice note paused, / })).toBeVisible()
    await main.getByRole('button', { name: 'Play', exact: true }).click()
    await expect(main.getByRole('button', { name: 'Stop playing' })).toBeVisible()
    await main.getByRole('button', { name: 'Go on recording' }).click()
    await page.keyboard.press('Enter')

    // The note goes alone, with what the demo's speech-to-text heard.
    await expect(main.getByRole('textbox', { name: 'Ask Tutor' })).toHaveValue('Still writing this')
    const sent = main.getByRole('article', { name: /^You, / }).last()
    // It takes a moment to be heard. Until then the last message is an earlier note.
    await expect(sent).not.toContainText('Did I say this right?')
    await expect(sent.getByRole('group', { name: 'Voice memo' })).toBeVisible()
    await sent.getByRole('button', { name: 'Show transcript' }).click()
    await expect(sent).toContainText('Can you check whether last night’s backup finished?')
  })

  test('Tutor’s earlier note plays with its transcript', async ({ page }) => {
    await page.goto('/g/demo-work/c/tutor')
    const note = chat(page, 'Tutor').getByRole('group', { name: 'Voice memo' }).first()
    await expect(note).toBeVisible()
    await note.getByRole('button', { name: 'Show transcript' }).click()
    await expect(note).toContainText('Ik wil graag een koffie met melk, alstublieft.')
  })
})

test('marks up a picture with a numbered note, sent with it as text', async ({ page }) => {
  await page.goto('/g/demo-work/c/tutor')
  const main = chat(page, 'Tutor')
  // A picture drawn in the page, as a file picked from disk.
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 320
    canvas.height = 200
    const context = canvas.getContext('2d')!
    context.fillStyle = '#dde'
    context.fillRect(0, 0, 320, 200)
    return canvas.toDataURL('image/png').split(',')[1]
  })
  await main
    .locator('input[type=file]')
    .first()
    .setInputFiles({ name: 'search.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })
  await main.getByRole('button', { name: 'Mark Up search.png' }).click()

  const dialog = page.getByRole('dialog', { name: 'Mark Up' })
  const picture = dialog.getByRole('img', { name: 'Picture, not marked yet' })
  await expect(picture).toBeVisible()
  await dialog.getByRole('radio', { name: 'Pin' }).click()
  await picture.click()
  await dialog.getByRole('textbox', { name: 'Pin 1' }).fill('the Filter button is cut off')
  await expect(dialog.getByRole('img', { name: 'Picture with 1 pin: 1, the Filter button is cut off' })).toBeVisible()
  await dialog.getByRole('button', { name: 'Done' }).click()
  await expect(dialog).toHaveCount(0)

  await main.getByRole('textbox', { name: 'Ask Tutor' }).fill('The search page is off on a phone.')
  await page.keyboard.press('Enter')
  await expect(main.getByRole('article', { name: /^You, / }).last()).toContainText('Notes on search.png: 1: the Filter button is cut off')
})

test('adds a picture of what you share on screen', async ({ page }) => {
  await page.goto('/g/demo-work/c/tutor')
  const main = chat(page, 'Tutor')
  await main.getByRole('button', { name: 'Attach' }).click()
  await page.getByRole('menuitem', { name: 'Picture of a Window' }).click()
  await expect(main.getByRole('button', { name: /^Remove (Screen|Window|Browser tab)\.png$/ })).toBeVisible()
  await expect(main.getByRole('textbox', { name: 'Ask Tutor' })).toBeFocused()
})

test('holding the push-to-talk key sends what was heard to the chat on screen', async ({ page }) => {
  // Settings › General › Push to Talk › Hold to talk: Right Control.
  await page.addInitScript(() => window.localStorage.setItem('usualbot.pushToTalkKey', 'ControlRight'))
  await page.goto('/g/demo-work/c/tutor')
  const main = chat(page, 'Tutor')
  await expect(main.getByRole('textbox', { name: 'Ask Tutor' })).toBeVisible()

  await page.keyboard.down('ControlRight')
  await expect(page.getByRole('status').filter({ hasText: /^Listening for Tutor$/ })).toHaveCount(1)
  await expect(page.getByText(/^Let go of Right (⌃|Ctrl) to send · Esc cancels$/)).toBeVisible()
  // Chromium's fake microphone, long enough to be heard.
  await page.waitForTimeout(1_500)
  await page.keyboard.up('ControlRight')
  await expect(page.getByRole('status').filter({ hasText: /^Sent to Tutor$/ })).toHaveCount(1)
  await expect(main.getByText('Can you check whether last night’s backup finished?').last()).toBeVisible()
})

test('the key held to talk doesn’t show the sidebar’s numbers, as the other one does', async ({ page }) => {
  // ⌘ on a Mac, Ctrl elsewhere.
  await page.addInitScript((key) => window.localStorage.setItem('usualbot.pushToTalkKey', key), `${mod}Right`)
  await page.goto('/g/demo-work/c/tutor')
  await expect(chat(page, 'Tutor').getByRole('textbox', { name: 'Ask Tutor' })).toBeVisible()
  const firstNumber = page.getByRole('complementary', { name: 'Chats' }).getByText(/^(⌘|Ctrl\+)1$/)

  await page.keyboard.down(`${mod}Right`)
  await expect(page.getByRole('status').filter({ hasText: /^Listening for Tutor$/ })).toHaveCount(1)
  await page.waitForTimeout(500)
  await expect(firstNumber).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.keyboard.up(`${mod}Right`)

  await page.keyboard.down(`${mod}Left`)
  await expect(firstNumber).toBeVisible()
  await page.keyboard.up(`${mod}Left`)
})

test('Esc while holding the key sends nothing', async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem('usualbot.pushToTalkKey', 'ControlRight'))
  await page.goto('/g/demo-work/c/tutor')
  await expect(chat(page, 'Tutor').getByRole('textbox', { name: 'Ask Tutor' })).toBeVisible()
  await page.keyboard.down('ControlRight')
  await expect(page.getByRole('status').filter({ hasText: /^Listening for Tutor$/ })).toHaveCount(1)
  await page.keyboard.press('Escape')
  await page.keyboard.up('ControlRight')
  await expect(page.getByRole('status').filter({ hasText: /^Listening for Tutor$/ })).toHaveCount(0)
  await expect(page.getByText(/^Sending to Tutor$/)).toHaveCount(0)
})
