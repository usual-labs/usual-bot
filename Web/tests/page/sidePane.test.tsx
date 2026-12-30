// @vitest-environment jsdom
/** The side pane (src/features/pane): each chat's own tabs beside it. */
import './browser'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { chatPreferences } from '@/features/settings/chatPreferences'
import { panesOf } from '@/model/pane/panes'
import { mediaHub } from '@/model/screen/mediaHub'
import { nameOf, openPage, type Page, tabs } from './openPage'

// jsdom can't draw a terminal. What has the keyboard, and what was printed, is enough here.
const screens = vi.hoisted(() => ({ focused: 0 }))
vi.mock('@xterm/xterm', () => ({
  Terminal: class {
    cols = 80
    rows = 24
    loadAddon() {}
    open() {}
    write() {}
    reset() {}
    focus() {
      screens.focused++
    }
    dispose() {}
    onData() {
      return { dispose: () => undefined }
    }
  }
}))
vi.mock('@xterm/addon-fit', () => ({ FitAddon: class { fit() {} } }))

const opened: string[] = []
beforeEach(() => {
  opened.length = 0
  vi.spyOn(window, 'open').mockImplementation((url) => (opened.push(String(url)), null))
})
afterEach(() => vi.restoreAllMocks())

const pane = () => document.querySelector<HTMLElement>('aside[aria-label="Side Pane"]')
const tab = (name: string) => [...document.querySelectorAll<HTMLElement>('[role=tab]')].find((element) => element.textContent === name)!
const shown = () => [...document.querySelectorAll<HTMLElement>('[role=tabpanel]')].find((element) => !element.hidden)!
const menuItems = () => [...document.querySelectorAll('[role=menuitem]')].map(nameOf)
const rows = () => [...shown().querySelectorAll('[data-library-row]')].map((row) => row.getAttribute('aria-label')!)

/** Chooses a tab as the mouse does, and says you work in the pane now. */
async function choose(name: string) {
  await act(async () => void tab(name).dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 })))
}
const command = (page: Page, key: string, more: KeyboardEventInit = {}) => page.key(document.body, key, { ctrlKey: true, ...more })

/** The demo's chat with a file, and Space showing it. */
async function openSpace(chat = 'c/ops') {
  const page = await openPage(`/g/{gateway}/${chat}`)
  await page.press('Show Side Pane')
  await page.settle(50)
  return page
}

describe('the side pane', () => {
  it('opens at the Bot’s Space, with what’s in the chat', async () => {
    const page = await openSpace()
    expect(tabs()).toEqual(['[Space]'])
    expect(shown().querySelector('h2')!.textContent).toBe('Ops’s Space')
    expect(rows().length).toBeGreaterThan(0)
    // One file, one row, however often it was named.
    expect(new Set(rows()).size).toBe(rows().length)
    await page.press('Hide Side Pane')
    expect(pane()).toBeNull()
  })

  it('opens a file as one tab, and closes it', async () => {
    const page = await openSpace()
    const row = shown().querySelector<HTMLElement>('[data-library-row]')!
    const name = row.querySelector('span span')!.textContent
    await act(async () => row.click())
    expect(tabs()).toEqual(['Space', `[${name}]`])
    await choose('Space')
    await act(async () => shown().querySelector<HTMLElement>('[data-library-row]')!.click())
    expect(tabs()).toEqual(['Space', `[${name}]`])
    expect(shown().querySelector('[data-slot=file-viewer]')).not.toBeNull()
    await page.press(`Close ${name}`)
    expect(tabs()).toEqual(['[Space]'])
  })

  it('is each chat’s own', async () => {
    const page = await openPage('/g/{gateway}/c/ops/profile')
    // An address that names a tab opens it, and becomes the chat's.
    expect(window.location.pathname).toBe('/g/demo-work/c/ops')
    expect(tabs()).toEqual(['Space', '[Profile]'])
    await page.press(/^Forge, /)
    await page.settle(50)
    expect(pane()).toBeNull()
    await page.press(/^Ops, /)
    await page.settle(50)
    expect(tabs()).toEqual(['Space', '[Profile]'])
  })

  it('offers what a Bot has in +', async () => {
    const page = await openSpace()
    await command(page, 't')
    await page.settle(50)
    expect(menuItems()).toEqual(['Side Chat', 'Browser', 'Computer', 'Terminal', 'Commands Ops Ran', 'Profile'])
    await page.press('Commands Ops Ran')
    expect(tabs()).toEqual(['Space', '[Commands]'])
  })

  it('has a room’s files, and its details in +', async () => {
    const page = await openSpace('r/launch')
    expect(shown().querySelector('h2')!.textContent).toBe('Launch crew’s Space')
    expect(rows().join()).toContain('launch-checklist.md')
    await command(page, 't')
    await page.settle(50)
    expect(menuItems()).toEqual(['Room Details'])
  })

  it('changes and closes tabs with keys, and puts the pane away at Space', async () => {
    const page = await openPage('/g/{gateway}/c/ops/profile')
    await command(page, 'i')
    expect(pane()).toBeNull()
    await command(page, 'i')
    expect(tabs()).toEqual(['Space', '[Profile]'])
    await command(page, '[', { shiftKey: true })
    expect(tabs()).toEqual(['[Space]', 'Profile'])
    await command(page, ']', { shiftKey: true })
    await choose('Profile')
    await command(page, 'w')
    expect(tabs()).toEqual(['[Space]'])
    await choose('Space')
    await command(page, 'w')
    expect(pane()).toBeNull()
    await command(page, 'b', { altKey: true })
    expect(tabs()).toEqual(['[Space]'])
  })

  it('leaves ⌘W to the window while you work in the chat', async () => {
    const page = await openPage('/g/{gateway}/c/ops/profile')
    await act(async () => void page.box().dispatchEvent(new MouseEvent('pointerdown', { bubbles: true })))
    await command(page, 'w')
    expect(tabs()).toEqual(['Space', '[Profile]'])
  })

  it('has a terminal for each tab, and ⌘J for the last one', async () => {
    const page = await openPage('/g/{gateway}/c/ops')
    await act(async () => chatPreferences.set('offersTerminal', false))
    await command(page, 'j')
    // It's off in Settings.
    expect(pane()).toBeNull()
    await act(async () => chatPreferences.set('offersTerminal', true))
    await command(page, 'j')
    expect(tabs()).toEqual(['Space', '[Terminal]'])
    await page.settle(50)
    expect(screens.focused).toBe(1)
    await choose('Space')
    await choose('Terminal')
    await page.settle(50)
    // You chose it again, so it has the keys again.
    expect(screens.focused).toBe(2)
    await command(page, 't')
    await page.settle(50)
    await act(async () => [...document.querySelectorAll<HTMLElement>('[role=menuitem]')].find((item) => nameOf(item) === 'Terminal')!.click())
    expect(tabs()).toEqual(['Space', 'Terminal', '[Terminal 2]'])
    await command(page, 'j')
    expect(pane()).toBeNull()
    await command(page, 'j')
    expect(tabs()).toEqual(['Space', 'Terminal', '[Terminal 2]'])
  })

  it('keeps the computer under your control while you look at another tab, and lets it go once you hand it back', async () => {
    const page = await openPage('/g/{gateway}/c/ops/computer')
    await page.settle(50)
    const computer = () => [...document.querySelectorAll<HTMLElement>('[role=tabpanel]')].find((element) => element.getAttribute('aria-labelledby') === 'pane-tab-computer')
    await choose('Space')
    expect(computer()).toBeUndefined()
    await choose('Computer')
    await page.settle(50)
    await page.press('Take Over')
    await choose('Space')
    expect(computer()!.hidden).toBe(true)
    await act(async () => void (await mediaHub(page.app).screen(page.app.active!, page.app.active!.contact('ops')!).handBack()))
    expect(computer()).toBeUndefined()
  })

  it('covers the chat in the smallest windows, until you go to a message', async () => {
    const width = window.innerWidth
    window.innerWidth = 720
    try {
      const page = await openSpace()
      expect(document.querySelector('main')!.hasAttribute('inert')).toBe(true)
      expect(page.app.active!.visibleContactId).toBeNull()
      await page.menu(shown().querySelector('[data-library-row]')!)
      await page.press('Show in Chat')
      await page.settle(50)
      expect(pane()).toBeNull()
      expect(page.app.active!.visibleContactId).toBe('ops')
    } finally {
      window.innerWidth = width
    }
  })
})

describe('a tab’s own window', () => {
  it('shows the tab alone, and moves back', async () => {
    const page = await openPage('/g/{gateway}/c/ops/tab/commands', { own: true })
    expect(document.querySelector('main h1')!.textContent).toBe('Ops’s Commands')
    expect(page.box()).toBeNull()
    expect(page.text()).toContain('$ ')
    const close = vi.spyOn(window, 'close').mockImplementation(() => undefined)
    await page.press('Move Back to Pane')
    expect(opened).toEqual(['/g/demo-work/c/ops/tab/commands'])
    expect(close).toHaveBeenCalled()
  })
})

it('the phone’s layout has no pane: a file covers the page', async () => {
  const page = await openPage('/g/{gateway}/c/ops/tab/commands', { phone: true })
  expect(window.location.pathname).toBe('/g/demo-work/c/ops')
  expect(pane()).toBeNull()
  await page.press(/^hermes-changes/)
  expect(document.querySelector('[data-slot=file-viewer]')).not.toBeNull()
  expect(panesOf(page.app.active!).of('ops').tabs).toEqual([])
  await page.press('Close')
  expect(document.querySelector('[data-slot=file-viewer]')).toBeNull()
})
