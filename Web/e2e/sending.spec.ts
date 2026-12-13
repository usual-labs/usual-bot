/**
 * More ways to send, in demo mode: a long paste goes as a file, and ⌘Z puts it back. The paste is
 * dispatched as an event, so the test never touches the system clipboard.
 */
import { expect, type Page, test } from '@playwright/test'

test.use({ viewport: { width: 1280, height: 800 } })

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
