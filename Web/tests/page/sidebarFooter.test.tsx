// @vitest-environment jsdom
/** The sidebar's foot: the connection's menu, and what needs you (src/features/sidebar/SidebarFooter.tsx). */
import { act } from 'react'
import { describe, expect, it } from 'vitest'
import { gatewayCheckup } from '@/model/checkup/GatewayCheckup'
import { openPage, type Page } from './openPage'

async function openMenu(page: Page, name: RegExp) {
  await act(async () => {
    page.button(name).dispatchEvent(Object.assign(new MouseEvent('pointerdown', { bubbles: true, button: 0 }), { pointerType: 'mouse' }))
  })
  await page.settle()
}
const rows = () => Array.from(document.querySelectorAll('[role=menuitem]')).map((row) => row.textContent)

describe('the sidebar’s foot', () => {
  it('opens a menu from the connection: the other gateways, Routines and Settings', async () => {
    const page = await openPage('/g/{gateway}')
    await openMenu(page, /^Gateway /)
    expect(rows().map((row) => row?.replace(/[⌥⇧⌘⌃].*|Ctrl.*/, ''))).toEqual(['Home', 'Gateways', 'Library', 'Connect Apps', expect.stringMatching(/^Routines/), 'Settings'])
    await page.press('Gateways')
    expect(window.location.pathname).toContain('/settings/gateway')
  })

  it('switches to another gateway straight from the menu', async () => {
    const page = await openPage('/g/{gateway}')
    await openMenu(page, /^Gateway Work/)
    const home = document.querySelector<HTMLElement>('[role=menuitem][aria-label="Switch to Home"]')
    expect(home?.getAttribute('aria-description')).toBe('New notifications')
    await act(async () => home!.click())
    await page.settle()
    expect(page.app.active?.id).toBe('demo-home')
    expect(window.location.pathname).toContain('/g/demo-home')
    await openMenu(page, /^Gateway Home/)
    expect(rows()[0]).toBe('Work')
  })

  it('counts what needs you, and has a row’s message ready for you to send', async () => {
    const page = await openPage('/g/{gateway}')
    const count = gatewayCheckup(page.app.active!).worthDoingCount
    expect(count).toBeGreaterThan(0)
    expect(page.button('Needs you').textContent).toBe(String(count))
    await openMenu(page, /^Needs you$/)
    const update = Array.from(document.querySelectorAll<HTMLElement>('[role=menuitem]')).find((row) => /Hermes .* is out/.test(row.textContent ?? ''))
    expect(update).toBeTruthy()
    await act(async () => update!.click())
    await page.settle(30)
    // The demo has no main Bot in its list, so it's Ask Hermes's sheet instead of that chat's box.
    expect(document.querySelector('[role=dialog]')?.textContent).toContain('Update Hermes to the newest version')
    expect(document.querySelector('[role=menu]')).toBeNull()
  })
})
