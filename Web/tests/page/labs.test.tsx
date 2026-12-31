// @vitest-environment jsdom
/** Settings › Labs, and the two places it can put what a Bot is doing. */
import { act } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, ApiFailure } from '@/api'
import { shadeDemo } from '@/demo/shades'
import type { ChatThread } from '@/model/chat/ChatThread'
import { replyShades } from '@/model/chat/shades/ReplyShades'
import { Labs, labs } from '@/model/settings/labs'
import { scoringKeys } from '@/model/settings/scoringKeys'
import { openPage, type Page } from './openPage'

afterEach(() =>
  act(() => {
    labs.setStatusPlace('row')
    labs.setShades(false)
    labs.setReplyBubbles(true)
    labs.setShadeCount(3)
    labs.setShadeFade('medium')
  })
)

const capsule = () => document.querySelector<HTMLElement>('[data-slot=status-capsule]')
const row = () => document.querySelector<HTMLElement>('[data-slot=status-row]')
const change = (thread: ChatThread, how: () => void) =>
  act(async () => {
    how()
    ;(thread as unknown as { changed(): void }).changed()
  })
async function wait(page: Page, isSo: () => boolean) {
  for (let tries = 0; tries < 80 && !isSo(); tries++) await page.settle(25)
  expect(isSo()).toBe(true)
}

describe('Settings › Labs', () => {
  it('has a menu for where a Bot’s status shows, and starts at the end of the chat', async () => {
    const page = await openPage('/settings/labs')
    await page.settle(10)
    expect(document.querySelector('[role=tab][data-state=active]')?.textContent).toBe('Labs')
    expect(page.text()).toContain('Bot status')
    expect(page.text()).toContain('At the end of the chat')
    expect(labs.statusPlace).toBe('row')
  })

  it('keeps Under its name once it’s chosen', () => {
    labs.setStatusPlace('name')
    expect(new Labs().statusPlace).toBe('name')
  })
})

describe('replies in bubbles', () => {
  const bubbles = () => document.querySelectorAll('.reply-bubble')

  it('are how a Bot’s words start, with a table on a card between them', async () => {
    const page = await openPage('/g/{gateway}/c/atlas')
    await wait(page, () => bubbles().length > 0 && document.querySelector('[role=group][aria-label=Table]') !== null)
    expect(document.querySelector('.reply-bubble table')).toBeNull()
  })

  it('go at once when they’re turned off, and stay off', async () => {
    const page = await openPage('/g/{gateway}/c/atlas')
    await wait(page, () => bubbles().length > 0)
    const words = document.querySelector('.reply-bubble')!.textContent!
    await act(async () => labs.setReplyBubbles(false))
    expect(bubbles()).toHaveLength(0)
    expect(page.text()).toContain(words)
    expect(new Labs().replyBubbles).toBe(false)
  })

  it('turn off in Settings › Labs', async () => {
    const page = await openPage('/settings/labs')
    await page.settle(10)
    const named = (toggle: Element) => document.getElementById(toggle.getAttribute('aria-labelledby') ?? '')?.textContent
    await act(async () => Array.from(document.querySelectorAll<HTMLElement>('[role=switch]')).find((toggle) => named(toggle) === 'Reply bubbles')!.click())
    expect(labs.replyBubbles).toBe(false)
  })
})

describe('the capsule', () => {
  it('has the reply and its goal, whose bar opens from it', async () => {
    labs.setStatusPlace('capsule')
    const page = await openPage('/g/{gateway}/c/ops')
    await wait(page, () => capsule() !== null)
    expect(capsule()!.dataset.status).toMatch(/^(working|typing)$/)
    expect(capsule()!.textContent).toMatch(/Goal \d+ of \d+/)
    expect(row()).toBeNull()
    const said = () => capsule()!.querySelector<HTMLButtonElement>('button[aria-expanded]')!
    const bars = () => document.querySelectorAll('[aria-label="Edit goal"], [aria-label="Pause goal"]').length
    const before = document.querySelector('main')!.textContent!.length
    await act(async () => said().click())
    expect(said().getAttribute('aria-expanded')).toBe('true')
    expect(document.querySelector('main')!.textContent!.length + bars()).toBeGreaterThan(before)
    await act(async () => said().click())
    expect(document.querySelector('main')!.textContent!.length).toBe(before)
  })

  it('says a Bot needs you, with a way to the card', async () => {
    labs.setStatusPlace('capsule')
    const page = await openPage('/g/{gateway}/c/forge')
    await wait(page, () => capsule()?.dataset.status === 'needsYou')
    expect(page.has('Show what the Bot needs')).toBe(true)
    expect(document.querySelector('[data-waiting-cards]')?.closest('[data-row]')).not.toBeNull()
  })
})

describe('the row', () => {
  it('ends the chat unless another place is chosen', async () => {
    const page = await openPage('/g/{gateway}/c/ops')
    await wait(page, () => row()?.dataset.status !== undefined)
    expect(capsule()).toBeNull()
    const rows = [...document.querySelectorAll('[data-row]')]
    expect(rows.at(-1)!.contains(row())).toBe(true)
  })

  it('takes no room at rest, and slides when it comes or goes by itself but not when a message comes with it', async () => {
    const page = await openPage('/g/{gateway}/c/atlas')
    const thread = page.app.active!.thread('atlas')
    await wait(page, () => row() !== null)
    const slides = () => row()!.className.includes('transition-[height]')
    expect(row()!.dataset.status).toBeUndefined()
    expect(row()!.textContent).toBe('')
    expect(row()!.className).toContain('h-0')
    await change(thread, () => thread.state.beginTurn())
    expect(row()!.dataset.status).toBeDefined()
    expect(slides()).toBe(true)
    await change(thread, () => {
      thread.state.addNotice('Done.')
      thread.state.isRunning = false
    })
    expect(row()!.dataset.status).toBeUndefined()
    expect(slides()).toBe(false)
  })

  it('leaves what waits on you to its card', async () => {
    const page = await openPage('/g/{gateway}/c/forge')
    await wait(page, () => row() !== null)
    expect(row()!.textContent).toBe('')
  })
})

it('has neither under its name', async () => {
  labs.setStatusPlace('name')
  const page = await openPage('/g/{gateway}/c/ops')
  await page.settle(100)
  expect(capsule() ?? row()).toBeNull()
})

describe('reply shading', () => {
  const shading = () => [...document.querySelectorAll<HTMLButtonElement>('[role=switch]')].at(-1)!
  const shaded = () => document.querySelectorAll('.message-markdown [data-shade]').length

  it('is off, and says where replies go before it’s turned on', async () => {
    const page = await openPage('/settings/labs')
    await page.settle(10)
    expect(shading().getAttribute('aria-checked')).toBe('false')
    expect(page.text()).toContain('Sends them and your messages to Vercel AI Gateway.')
    expect(page.text()).not.toContain('API key')
  })

  it('takes a key once it’s on', async () => {
    shadeDemo()
    const page = await openPage('/settings/labs')
    await page.settle(10)
    await act(async () => shading().click())
    await wait(page, () => page.has('Remove the Vercel AI Gateway key'))
    const row = () => document.querySelector('[aria-label="Test the Vercel AI Gateway key"]')?.parentElement?.textContent
    expect(row()).toBe('API keySavedTestRemove')
    await page.press('Test the Vercel AI Gateway key')
    expect(row()).toBe('API keySavedTesting…Remove')
    await wait(page, () => row() === 'API keyWorkingTestRemove')
    await page.press('Remove the Vercel AI Gateway key')
    expect(page.has('Save')).toBe(true)
    expect(document.querySelector('input[type=password]')).not.toBeNull()
  })

  it('says right away whether a key typed in works, and keeps one that doesn’t in the field', async () => {
    shadeDemo()
    scoringKeys.saved = { vercel: false, openrouter: false }
    labs.setShades(true)
    const page = await openPage('/settings/labs')
    await wait(page, () => page.has('Save'))
    const field = () => document.querySelector<HTMLInputElement>('input[type=password]')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field(), 'made-up-key')
      field().dispatchEvent(new Event('input', { bubbles: true }))
    })
    scoringKeys.isDemo = false
    const save = vi.spyOn(api, 'saveScoringKey').mockRejectedValueOnce(new ApiFailure(402, 'no_credit', 'Your account is out of credit.'))
    await page.press('Save')
    await page.settle(10)
    expect(document.querySelector('[role=alert]')?.textContent).toBe('Your account is out of credit.')
    expect(field().value).toBe('made-up-key')
    save.mockResolvedValueOnce({ vercel: true, openrouter: false })
    await page.press('Save')
    await page.settle(10)
    expect(save).toHaveBeenLastCalledWith('vercel', 'made-up-key')
    expect(document.querySelector('[role=alert]')).toBeNull()
    expect(document.querySelector('[aria-label="Test the Vercel AI Gateway key"]')?.parentElement?.textContent).toBe('API keyWorkingTestRemove')
  })

  it('shows what its choices do on an example, and nothing of them while it’s off', async () => {
    shadeDemo()
    const page = await openPage('/settings/labs')
    await page.settle(10)
    expect(page.text()).not.toContain('Should I publish')
    await act(async () => labs.setShades(true))
    const example = () => document.querySelector('[aria-label="Example reply"]')!
    const shades = () => [...example().querySelectorAll<HTMLElement>('[data-shade]')].map((line) => line.dataset.shade)
    expect(shades()).toEqual(['plain', 'quiet'])
    await act(async () => labs.setShadeCount(4))
    expect(shades()).toEqual(['useful', 'plain', 'quiet'])
    await act(async () => labs.setShadeCount(2))
    expect(shades()).toEqual(['plain'])
    await act(async () => labs.setShadeFade('strong'))
    expect(example().querySelector('.fade-strong')).not.toBeNull()
  })

  it('shades the long replies of a chat, and lets go of them when it’s turned off', async () => {
    shadeDemo()
    const page = await openPage('/g/{gateway}/c/scribe')
    await page.settle(400)
    expect(shaded()).toBe(0)
    await act(async () => labs.setShades(true))
    await wait(page, () => shaded() > 0)
    expect(replyShades.problem).toBeNull()
    expect(document.querySelector('[data-shade=useful]')).toBeNull()
    await act(async () => labs.setShadeCount(4))
    expect(document.querySelector('[data-shade=useful]')).not.toBeNull()
    await act(async () => labs.setShadeFade('gentle'))
    expect(document.querySelector('.fade-gentle [data-shade]')).not.toBeNull()
    await act(async () => labs.setShades(false))
    expect(shaded()).toBe(0)
  })
})
