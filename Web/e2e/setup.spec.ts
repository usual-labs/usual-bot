/**
 * Hermes setup in demo mode: Settings › Gateway's Models and keys, Messaging apps, Ask Hermes
 * and Bring Over, on the Home gateway, whose main Bot does what the app has no screen for. A reply
 * that failed for a provider's sign-in opens Models and keys too.
 */
import { expect, type Page, test } from '@playwright/test'

const mod = process.platform === 'darwin' ? 'Meta' : 'Control'
const appKey = mod === 'Meta' ? 'Control+Meta' : 'Control+Alt'

/** Settings › Gateway on Home, from Hermes's chat. */
async function connectionSettings(page: Page) {
  await page.goto('/g/demo-home/c/default')
  await expect(page.getByRole('heading', { level: 1, name: 'Hermes' })).toBeVisible()
  await page.keyboard.press(`${appKey}+Comma`)
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await settings.getByRole('tab', { name: 'Gateway' }).click()
  await expect(page).toHaveURL(/\/settings\/gateway$/)
  return settings
}

test.describe('wide page', () => {
  test.use({ viewport: { width: 1280, height: 800 } })

  test('approves someone on Messaging apps and shows the model in use', async ({ page }) => {
    const settings = await connectionSettings(page)
    await settings.getByRole('button', { name: /^Messaging apps/ }).click()
    await expect(page).toHaveURL(/\/settings\/gateway\?page=messaging$/)
    await expect(settings.getByRole('heading', { name: 'Messaging apps' })).toBeVisible()
    const waiting = settings.getByRole('region', { name: 'Waiting for your OK' })
    await waiting.getByRole('button', { name: 'Approve Mira Jansen' }).click()
    await expect(settings.getByRole('region', { name: 'Allowed people' }).getByText('Mira Jansen')).toBeVisible()
    await expect(waiting).toBeHidden()
    await expect(settings.getByRole('region', { name: 'Your apps' }).getByText('Discord')).toBeVisible()

    // Back to the Gateway page, then Models and keys in its place.
    await settings.getByRole('button', { name: 'Gateway' }).first().click()
    await expect(page).toHaveURL(/\/settings\/gateway$/)
    await settings.getByRole('button', { name: /^Model\b/ }).click()
    await expect(settings.getByRole('heading', { name: 'Models and keys' })).toBeVisible()
    await expect(settings.getByText('Free trial')).toBeVisible()
    // Close goes back to the chat, not to the Gateway page.
    await page.keyboard.press('Escape')
    await expect(page).toHaveURL(/\/c\/default$/)
  })

  test('asks the main Bot to connect email, and it looks first', async ({ page }) => {
    const settings = await connectionSettings(page)
    await settings.getByRole('button', { name: 'Ask Hermes…' }).click()
    const sheet = page.getByRole('dialog', { name: 'Ask Hermes' })
    await sheet.getByRole('button', { name: /Connect email or a calendar/ }).click()
    await expect(sheet.getByRole('textbox')).toHaveValue(/Connect my email and calendar/)
    await sheet.getByRole('button', { name: 'Send' }).click()
    await expect(sheet).toBeHidden()
    await expect(page).toHaveURL(/\/c\/default$/)
    // It looks first (Simple view folds the command away), then says its plan.
    await expect(page.getByRole('paragraph').filter({ hasText: 'Gmail and Google Calendar can both connect. Here’s my plan:' })).toBeVisible()
  })

  test('brings Scout and Penny over from Grok Bot', async ({ page }) => {
    test.setTimeout(60_000)
    const settings = await connectionSettings(page)
    await settings.getByRole('button', { name: 'Bring over another bot' }).click()
    const sources = page.getByRole('dialog', { name: 'Where are you coming from?' })
    await sources.getByRole('button', { name: 'Grok Bot' }).click()
    const steps = page.getByRole('dialog', { name: 'Bring your Grok Bots' })
    await expect(steps.getByText('Scout.json')).toBeVisible()
    await expect(steps.getByText('Penny.json')).toBeVisible()
    await steps.getByRole('button', { name: 'Continue' }).click()
    const preview = page.getByRole('dialog', { name: 'Ready to bring over' })
    await expect(preview.getByText('From Scout and Penny. Nothing is written yet.')).toBeVisible()
    await preview.getByRole('button', { name: 'Bring Over' }).click()
    await expect(page).toHaveURL(/\/c\/default$/)

    const arrival = page.getByRole('dialog', { name: 'Scout and Penny are here' })
    await expect(arrival).toBeVisible({ timeout: 30_000 })
    await expect(arrival.getByText('6 routines are paused')).toBeVisible()
    await arrival.getByRole('button', { name: 'Turn On' }).click()
    await expect(arrival.getByText('Routines are on')).toBeVisible()
    await arrival.getByRole('button', { name: 'Open Scout' }).click()
    await expect(page).toHaveURL(/\/c\/scout$/)
  })
  test('opens Models and keys from a reply that failed for a provider’s sign-in', async ({ page }) => {
    await page.goto('/g/demo-home/c/pantry')
    await page.getByRole('button', { name: 'Sign In Again' }).click()
    const sheet = page.getByRole('dialog', { name: 'Model' })
    await expect(sheet.getByText('Nous Portal · Hermes-4-405B')).toBeVisible()
    await expect(sheet.getByText('You’re offline', { exact: false })).toHaveCount(0)
    await sheet.getByRole('button', { name: 'Done' }).click()
    await expect(sheet).toHaveCount(0)
  })
})

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })

  test('opens Messaging apps in place of the Gateway page, and comes back', async ({ page }) => {
    await page.goto('/settings/gateway')
    await page.getByRole('button', { name: /^Messaging apps/ }).click()
    await expect(page.getByRole('heading', { name: 'Messaging apps' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Connect Telegram' })).toBeVisible()
    await page.getByRole('button', { name: 'Gateway' }).click()
    await expect(page).toHaveURL(/\/settings\/gateway$/)
  })
})
