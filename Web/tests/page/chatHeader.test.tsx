// @vitest-environment jsdom
import './browser'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { setUpMessage } from '@/model/screen/setUpAsk'
import { labs } from '@/model/settings/labs'
import { nameOf, openPage, type Page, tabs } from './openPage'

const name = () => document.querySelector<HTMLElement>('main:last-of-type header [data-slot=chat-name]')!
/** The line under the name, as a screen reader reads it. */
const line = () => nameOf(name().querySelector('[data-mark]')!.parentElement!)
const findField = () => document.querySelector('main input[aria-label^="Find in"]')
/** The mouse down on the name for `ms`, then up. */
async function hold(page: Page, ms: number) {
  const pointer = (type: string) => act(async () => void name().dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0 })))
  await pointer('pointerdown')
  await page.settle(ms)
  await pointer('pointerup')
  await act(async () => name().click())
}
const menuItems = () => [...document.querySelectorAll('[role=menuitem]')].map(nameOf)

describe('the name over a chat', () => {
  for (const [where, path] of [['a Bot’s chat', 'c/ops'], ['a room', 'r/launch']] as const) {
    it(`is one line over ${where}`, async () => {
      await openPage(`/g/{gateway}/${path}`)
      expect(name().querySelector('[data-mark]')).toBeNull()
      expect(document.querySelector('.chat-under-one-line')).not.toBeNull()
    })
  }
})

describe('the name over a chat, with its line', () => {
  beforeEach(() => labs.setStatusPlace('name'))
  afterEach(() => act(() => labs.setStatusPlace('row')))

  it('says a Bot at rest is online', async () => {
    await openPage('/g/{gateway}/c/scribe')
    expect(line()).toBe('Online')
  })

  it('says what a Bot left running, and its profile stops it', async () => {
    const page = await openPage('/g/{gateway}/c/forge/profile')
    expect(line()).toBe('Running in the background, 4 minutes')
    await page.press('Stop what’s running in the background')
    await page.settle(1500)
    expect(page.has('Stop what’s running in the background')).toBe(false)
    expect(line()).toBe('Online')
  })

  it('says that the Bot works', async () => {
    await openPage('/g/{gateway}/c/ops')
    expect(line()).toMatch(/^(Working|Typing)/)
  })

  it('says how many Bots a room has', async () => {
    await openPage('/g/{gateway}/r/launch')
    expect(line()).toMatch(/^\d Bots$/)
  })

  it('has what you can do with the Bot in its menu, and a call and the side pane beside it', async () => {
    const page = await openPage('/g/{gateway}/c/forge')
    expect([...document.querySelectorAll('header button')].map(nameOf).slice(1)).toEqual(['Voice Call', 'Show Side Pane'])
    await page.menu(name())
    const items = menuItems()
    expect(items.slice(0, 4)).toEqual(['Voice Call', 'Find in Chat', 'Forge’s Computer', 'Forge’s Browser'])
    expect(items).toEqual(expect.arrayContaining(['Notifications', 'What You’ve Allowed', 'Open in New Window', 'Copy Link', 'Export Chat']))
    expect(items.some((item) => item.endsWith('…'))).toBe(false)
  })

  for (const [where, path] of [['a chat', 'c/forge'], ['a room', 'r/launch']] as const) {
    it(`opens Find when held down over ${where}, and not what a click opens`, async () => {
      const page = await openPage(`/g/{gateway}/${path}`)
      await hold(page, 600)
      expect(findField()).not.toBeNull()
      expect(window.location.pathname).toMatch(new RegExp(`/${path}$`))
    })
  }

  it('opens the profile from a click that wasn’t held', async () => {
    const page = await openPage('/g/{gateway}/c/forge')
    await hold(page, 50)
    await page.settle(600)
    expect(findField()).toBeNull()
    expect(tabs()).toEqual(['Space', '[Profile]'])
  })

  it('has its menu on a click in the chat’s own window, and Find when held', async () => {
    const page = await openPage('/g/{gateway}/c/forge', { own: true })
    await hold(page, 50)
    await page.settle()
    expect(menuItems()).toContain('Find in Chat')
    await page.key(document.querySelector('[role=menu]')!, 'Escape')
    await page.settle(300)
    await hold(page, 600)
    expect(menuItems()).toEqual([])
    expect(findField()).not.toBeNull()
  })

  it('puts the same actions at the top of the profile', async () => {
    const page = await openPage('/g/{gateway}/c/forge/profile')
    for (const label of ['Voice Call', 'Find in Chat', 'Forge’s Computer', 'Forge’s Browser']) expect(page.has(label)).toBe(true)
    expect(page.text()).toContain('Notify Me')
  })
})

describe('a computer or browser that isn’t set up', () => {
  for (const machine of ['computer', 'browser'] as const) {
    it(`puts a question about the ${machine} in the Bot’s own box, once, after what’s typed`, async () => {
      const page = await openPage('/g/{gateway}/c/scribe/profile')
      await page.type('Morning')
      const name = machine === 'computer' ? 'Scribe’s Computer' : 'Scribe’s Browser'
      await page.press(name)
      await page.settle(50)
      await page.press(name)
      await page.settle(50)
      expect(page.box().value).toBe(`Morning\n\n${setUpMessage(machine)}`)
      expect(tabs()).toEqual(['Space', '[Profile]'])
    })
  }

  it('has no buttons over a room, which has a side pane', async () => {
    await openPage('/g/{gateway}/r/launch')
    expect([...document.querySelectorAll('header button')].map(nameOf).slice(1)).toEqual(['Show Side Pane'])
  })
})

describe('a message on a wide page', () => {
  afterEach(() => act(() => labs.setReplyBubbles(true)))

  it('has a few actions beside its bubble, and the rest behind ⋯', async () => {
    const page = await openPage('/g/{gateway}/c/forge')
    const reply = [...document.querySelectorAll('article[aria-label^="Forge"]')].at(-1)!
    const bar = reply.querySelector('.message-bar')!
    expect([...bar.querySelectorAll('button')].map(nameOf)).toEqual(['React', 'Reply', 'More'])
    expect(document.querySelector('article[aria-label^="You"] .message-bar')!.querySelectorAll('button')).toHaveLength(2)
    await page.key(bar.querySelector('button:last-of-type')!, 'Enter')
    await page.settle(50)
    expect(menuItems().slice(0, 2)).toEqual(['Copy', 'Read Aloud'])
    // The time, which has left the bar.
    expect(document.querySelector('[role=menu]')!.textContent).toMatch(/\d:\d\d/)
  })

  it('has the same actions under it with bubbles off, whoever wrote it, and Read Aloud under a Bot’s', async () => {
    labs.setReplyBubbles(false)
    const page = await openPage('/g/{gateway}/c/forge')
    const replies = [...document.querySelectorAll('article[aria-label^="Forge"]')]
    expect(replies.length).toBeGreaterThan(0)
    const icons = [...replies.at(-1)!.querySelectorAll('.message-bar button')].map(nameOf)
    expect(icons).toEqual(['React', 'Reply', 'Copy', 'Read Aloud', 'More'])
    const yours = document.querySelector('article[aria-label^="You"]')!
    expect([...yours.querySelectorAll('.message-bar button')].map(nameOf)).toEqual(['Reply', 'Copy', 'More'])
    // Under the words, not before them.
    expect(yours.querySelector('.message-text')!.compareDocumentPosition(yours.querySelector('.message-bar')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(page.text()).not.toMatch(/Thinking…|Typing…/)
  })
})
