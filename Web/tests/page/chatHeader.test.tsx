// @vitest-environment jsdom
import './browser'
import { describe, expect, it } from 'vitest'
import { setUpMessage } from '@/model/screen/setUpAsk'
import { nameOf, openPage } from './openPage'

const name = () => document.querySelector<HTMLElement>('main:last-of-type header [data-slot=chat-name]')!
/** The line under the name, as a screen reader reads it. */
const line = () => nameOf(name().querySelector('[data-mark]')!.parentElement!)
const menuItems = () => [...document.querySelectorAll('[role=menuitem]')].map(nameOf)

describe('the name over a chat', () => {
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

  it('has what you can do with the Bot in its menu, and a call, its computer and browser beside it', async () => {
    const page = await openPage('/g/{gateway}/c/forge')
    expect([...document.querySelectorAll('header button')].map(nameOf).slice(1)).toEqual(['Voice Call', 'Forge’s Computer', 'Forge’s Browser'])
    await page.menu(name())
    const items = menuItems()
    expect(items.slice(0, 2)).toEqual(['Voice Call', 'Find in Chat'])
    expect(items).toEqual(expect.arrayContaining(['Notifications', 'What You’ve Allowed', 'Open in New Window', 'Copy Link', 'Export Chat']))
    expect(items.some((item) => item.endsWith('…'))).toBe(false)
  })

  it('puts the same actions at the top of the profile', async () => {
    const page = await openPage('/g/{gateway}/c/forge/profile')
    expect(page.has('Voice Call')).toBe(true)
    expect(page.has('Find in Chat')).toBe(true)
    expect(page.text()).toContain('Notify Me')
  })
})

describe('a computer or browser that isn’t set up', () => {
  for (const machine of ['computer', 'browser'] as const) {
    it(`puts a question about the ${machine} in the Bot’s own box, once, after what’s typed`, async () => {
      const page = await openPage('/g/{gateway}/c/scribe')
      await page.type('Morning')
      const name = machine === 'computer' ? 'Scribe’s Computer' : 'Scribe’s Browser'
      await page.press(name)
      await page.settle(50)
      await page.press(name)
      await page.settle(50)
      expect(page.box().value).toBe(`Morning\n\n${setUpMessage(machine)}`)
      expect(window.location.pathname).toMatch(/\/c\/scribe$/)
    })
  }

  it('has no buttons over a room', async () => {
    await openPage('/g/{gateway}/r/launch')
    expect([...document.querySelectorAll('header button')]).toHaveLength(1)
  })
})

describe('a reply on a wide page', () => {
  it('has its actions under it: Copy and Read Aloud as icons', async () => {
    const page = await openPage('/g/{gateway}/c/forge')
    const replies = [...document.querySelectorAll('article[aria-label^="Forge"]')]
    expect(replies.length).toBeGreaterThan(0)
    const icons = [...replies.at(-1)!.querySelectorAll('.message-bar button')].map(nameOf)
    expect(icons).toEqual(['React', 'Reply', 'Copy', 'Read Aloud', 'More'])
    const yours = document.querySelector('article[aria-label^="You"]')!
    expect([...yours.querySelectorAll('.message-bar button')].map(nameOf)).toEqual(['Reply', 'More'])
    expect(page.text()).not.toMatch(/Thinking…|Typing…/)
  })
})
