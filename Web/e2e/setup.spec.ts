/**
 * Hermes setup in demo mode: Ask Hermes (the Settings sidebar's button) and Bring Over (Settings › Bots),
 * on the Home gateway, whose main Bot does what the app has no screen for.
 */
import { expect, type Page, test } from '@playwright/test'

const mod = process.platform === 'darwin' ? 'Meta' : 'Control'

/** Settings › Bots on Home, from Hermes's chat. */
async function botsSettings(page: Page) {
  await page.goto('/g/demo-home/c/default')
  await expect(page.getByRole('heading', { level: 1, name: 'Hermes' })).toBeVisible()
  await page.keyboard.press(`${mod}+Comma`)
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await settings.getByRole('tab', { name: 'Bots' }).click()
  await expect(page).toHaveURL(/\/settings\/bots$/)
  return settings
}

test.describe('wide page', () => {
  test.use({ viewport: { width: 1280, height: 800 } })

  test('asks the main Bot to connect email, and it looks first', async ({ page }) => {
    const settings = await botsSettings(page)
    await settings.getByRole('button', { name: 'Ask Hermes' }).click()
    const sheet = page.getByRole('dialog', { name: 'Ask Hermes' })
    await sheet.getByRole('button', { name: /Connect email or a calendar/ }).click()
    await expect(sheet.getByRole('textbox')).toHaveValue(/Connect my email and calendar/)
    await sheet.getByRole('button', { name: 'Send' }).click()
    await expect(sheet).toBeHidden()
    await expect(page).toHaveURL(/\/c\/default$/)
    // It looks first (the command stays folded away), then says its plan.
    await expect(page.getByRole('paragraph').filter({ hasText: 'Gmail and Google Calendar can both connect. Here’s my plan:' })).toBeVisible()
  })

  test('brings Scout and Penny over from Grok Bot', async ({ page }) => {
    test.setTimeout(60_000)
    const settings = await botsSettings(page)
    await settings.getByRole('button', { name: 'Bring Over Another Bot' }).click()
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
})

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })

  test('lists the pages under the gateways, and comes back from one', async ({ page }) => {
    await page.goto('/settings')
    for (const name of ['General', 'Bots', 'Connect Apps', 'Help & About']) await expect(page.getByRole('button', { name })).toBeVisible()
    await page.getByRole('button', { name: 'Bots' }).click()
    await expect(page).toHaveURL(/\/settings\/bots$/)
    await expect(page.getByRole('button', { name: 'Ask Hermes' })).toBeVisible()
    await page.getByRole('button', { name: 'Settings' }).click()
    await expect(page).toHaveURL(/\/settings$/)
  })
})
