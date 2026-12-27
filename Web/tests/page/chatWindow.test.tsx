// @vitest-environment jsdom
/** A chat in a window of its own (src/features/shell/ChatWindow.tsx). */
import './browser'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nameOf, openPage } from './openPage'

const opened: string[] = []
const name = () => document.querySelector<HTMLElement>('main header [data-slot=chat-name]')!
const menuItems = () => [...document.querySelectorAll('[role=menuitem]')].map(nameOf)

beforeEach(() => {
  opened.length = 0
  // No main window is open here, so it's a new tab.
  vi.spyOn(window, 'open').mockImplementation((url) => (opened.push(String(url)), null))
})
afterEach(() => vi.restoreAllMocks())

describe('a chat’s own window', () => {
  it('is the conversation and the message box, titled with the Bot’s name', async () => {
    const page = await openPage('/g/{gateway}/c/forge', { own: true })
    expect(document.title).toBe('Forge')
    expect(page.box()).not.toBeNull()
    expect(document.querySelector('nav')).toBeNull()
    expect(page.has('Back to Chats')).toBe(false)
    expect(page.app.active!.visibleContactId).toBe('forge')
  })

  it('has the name’s menu on a click, without a way to another window', async () => {
    const page = await openPage('/g/{gateway}/c/forge', { own: true })
    await page.settle(50)
    await act(async () => void name().dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 })))
    expect(menuItems()).toEqual(expect.arrayContaining(['Voice Call', 'Copy Link', 'What You’ve Allowed']))
    expect(menuItems()).not.toContain('Open in New Window')
  })

  it('opens anything but its chat in the main window', async () => {
    const page = await openPage('/g/{gateway}/c/forge', { own: true })
    const gateway = page.app.active!.id
    await page.settle(50)
    await act(async () => void name().dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 })))
    await page.press('What You’ve Allowed')
    await page.settle(50)
    expect(opened).toEqual([expect.stringMatching(new RegExp(`^/g/${gateway}/c/forge/profile/allowed`))])
    expect(window.location.pathname).toBe(`/g/${gateway}/c/forge`)
  })

  it('has a room too, and says when its chat is gone', async () => {
    await openPage('/g/{gateway}/r/launch', { own: true })
    expect(document.title).toBe('Launch crew')
    document.body.innerHTML = ''
    const page = await openPage('/g/{gateway}/c/nobody', { own: true })
    expect(page.text()).toContain('This chat was deleted or hidden. Close the window.')
  })
})
