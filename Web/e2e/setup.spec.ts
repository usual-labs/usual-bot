/**
 * Hermes setup in demo mode: Ask Hermes (the Settings sidebar's button) and Bring Over (a phone's
 * Settings › Gateway), on the Home gateway, whose main Bot does what the app has no screen for.
 */
import { expect, type Page, test } from '@playwright/test'

const mod = process.platform === 'darwin' ? 'Meta' : 'Control'

/** Settings on Home, from Hermes's chat. */
async function openSettings(page: Page) {
  await page.goto('/g/demo-home/c/default')
  await expect(page.getByRole('heading', { level: 1, name: 'Hermes' })).toBeVisible()
  await page.keyboard.press(`${mod}+Comma`)
  return page.getByRole('dialog', { name: 'Settings' })
}

test.describe('wide page', () => {
  test.use({ viewport: { width: 1280, height: 800 } })

  test('asks the main Bot to connect email, and it looks first', async ({ page }) => {
    const settings = await openSettings(page)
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

})

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })

  test('lists the pages under the gateways, and comes back from one', async ({ page }) => {
    await page.goto('/settings')
    for (const name of ['General', 'Connect Apps', 'Help & About']) await expect(page.getByRole('button', { name })).toBeVisible()
    await page.getByRole('button', { name: 'General' }).click()
    await expect(page).toHaveURL(/\/settings\/general$/)
    await expect(page.getByRole('heading', { name: 'Hidden Bots' })).toBeVisible()
    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    await expect(page).toHaveURL(/\/settings$/)
  })
  test('brings Scout and Penny over from Grok Bot', async ({ page }) => {
    test.setTimeout(60_000)
    await page.goto('/g/demo-home/c/default')
    await expect(page.locator('[data-slot=message-box]')).toBeVisible()
    // Without a reload, which would start the demo on Work again: Home's main Bot does the bringing over.
    await page.evaluate(() => {
      window.history.pushState(null, '', '/settings/gateway')
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
    await page.getByRole('button', { name: 'Bring Over Another Bot' }).click()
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
