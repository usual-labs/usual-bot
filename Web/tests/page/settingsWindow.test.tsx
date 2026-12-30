// @vitest-environment jsdom
/** The wide Settings window: its sidebar, Search, and the gateways that notify you. */
import './browser'
import { act } from 'react'
import { describe, expect, it } from 'vitest'
import { notificationCenter } from '@/model/notifications/center'
import { openPage } from './openPage'

const sections = () => [...document.querySelectorAll('section h3')].map((title) => title.textContent)
const tabs = () => [...document.querySelectorAll('[role=tab]')].map((tab) => tab.textContent)

describe('the Settings window', () => {
  it('lists the pages by who a change reaches, and lands an old address where its settings went', async () => {
    const page = await openPage('/settings/plugins')
    await page.settle(10)
    expect(tabs()).toEqual(['General', 'Notifications', 'Voice', 'Privacy & Security', 'Labs', 'Gateway', 'Usage', 'Storage', 'Connect Apps', 'Help & About'])
    expect(document.querySelector('[role=tab][data-state=active]')?.textContent).toBe('Connect Apps')
    expect(sections()).toEqual(expect.arrayContaining(['Plugins', 'Watching a Bot’s browser']))
  })

  it('finds a setting and opens its page there', async () => {
    const page = await openPage('/settings/general')
    await page.settle(10)
    const field = document.querySelector<HTMLInputElement>('input[aria-label="Search settings"]')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, 'picture')
      field.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(page.text()).toContain('Connect Apps › Watching a Bot’s browser')
    await page.press(/^Picture quality/)
    await page.settle(10)
    expect(window.location.pathname).toBe('/settings/apps')
    expect(document.querySelector('[data-settings-section="Watching a Bot’s browser"]')?.hasAttribute('data-found')).toBe(true)
  })

  it('has a switch for each gateway that may notify you', async () => {
    const page = await openPage('/settings/notifications')
    await page.settle(10)
    const from = [...document.querySelectorAll('section')].find((section) => section.querySelector('h3')?.textContent === 'Notify me from')!
    const switches = [...from.querySelectorAll<HTMLButtonElement>('[role=switch]')]
    expect(switches).toHaveLength(page.app.gateways.length)
    const other = page.app.gateways.find((gateway) => gateway.id !== page.app.active!.id)!
    const choices = notificationCenter(page.app).choices
    expect(choices.notifies(other.id)).toBe(true)
    await act(async () => switches[page.app.gateways.indexOf(other)]!.click())
    expect(choices.notifies(other.id)).toBe(false)
    await act(async () => choices.setNotifies(other.id, true))
  })
})
