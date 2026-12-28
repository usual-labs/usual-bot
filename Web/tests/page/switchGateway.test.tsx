// @vitest-environment jsdom
/** Switching gateway in Settings, and where closing Settings goes afterwards. */
import { act } from 'react'
import { describe, expect, it } from 'vitest'
import { openPage, type Page } from './openPage'

const path = () => window.location.pathname

/** Settings › Gateway, from the menu at the sidebar's foot. */
async function openSettings(page: Page) {
  await act(async () => {
    page.button(/^Gateway /).dispatchEvent(Object.assign(new MouseEvent('pointerdown', { bubbles: true, button: 0 }), { pointerType: 'mouse' }))
  })
  await page.settle()
  await page.press('Gateways')
  await page.settle()
  expect(path()).toBe('/settings/gateway')
}

describe('switching gateway in Settings', () => {
  it('goes to the new gateway’s chats when Settings closes', async () => {
    const page = await openPage('/g/{gateway}')
    const first = page.app.active!.id
    await openSettings(page)
    await page.press('Switch')
    const second = page.app.active!.id
    expect(second).not.toBe(first)
    await page.press('Close Settings')
    await page.settle(100)
    expect(path()).toBe(`/g/${second}`)
    expect(page.app.active!.id).toBe(second)
  })

  it('does so when Settings closes before the page has caught up', async () => {
    const page = await openPage('/g/{gateway}')
    await openSettings(page)
    // The router draws a new address when it gets to it, so a quick press still sees the old one.
    await act(async () => {
      page.button('Switch').click()
      page.button('Close Settings').click()
    })
    const second = page.app.active!.id
    await page.settle(100)
    expect(path()).toBe(`/g/${second}`)
    expect(page.app.active!.id).toBe(second)
  })

  it('goes back to the page it was opened from on the same gateway', async () => {
    const page = await openPage('/g/{gateway}/c/ops')
    const from = path()
    await openSettings(page)
    await page.press('Close Settings')
    await page.settle(100)
    expect(path()).toBe(from)
  })
})
