// @vitest-environment jsdom
/** Swipes over a chat's messages, by trackpad and by finger (src/features/thread/messageSwipes.ts). */
import { act } from 'react'
import { describe, expect, it } from 'vitest'
import { openPage, type Page } from './openPage'

const chat = '/g/{gateway}/c/scribe'
const log = () => document.querySelector<HTMLElement>('[role=log]')!
const mine = () => document.querySelector<HTMLElement>('article[data-mine]')!
const quotes = () => document.querySelector('[aria-label="Quotes in your message"], [aria-label^="Replying to"]')
const time = () => document.querySelector<HTMLElement>('[data-message-time]')!

async function wheel(target: Element, moves: number[]) {
  await act(async () => {
    for (const deltaX of moves) target.dispatchEvent(new WheelEvent('wheel', { deltaX, bubbles: true, cancelable: true }))
  })
}
/** The chat, once its messages are in. */
async function open(): Promise<Page> {
  const page = await openPage(chat)
  for (let tries = 0; !mine() && tries < 50; tries++) await page.settle(20)
  return page
}
const lifted = (page: Page) => page.settle(620)

describe('a swipe over a chat', () => {
  it('to the left shows each message’s time while the fingers are down', async () => {
    const page = await open()
    await wheel(mine(), [10, 30, 40])
    expect(log().dataset.times).toBe('')
    expect(mine().style.transform).toBe('translateX(-64px)')
    expect(time().style.opacity).toBe('1')
    expect(time().textContent).toMatch(/\d:\d\d/)
    await lifted(page)
    expect(log().dataset.times).toBeUndefined()
    expect(mine().style.transform).toBe('')
  })

  it('to the right replies to the message once it’s far enough', async () => {
    const page = await open()
    await wheel(mine(), [-10, -20])
    expect(mine().style.transform).toBe('translateX(30px)')
    await lifted(page)
    expect(quotes()).toBeNull()
    await wheel(mine(), [-30, -40])
    await lifted(page)
    expect(mine().style.transform).toBe('')
    expect(quotes()).not.toBeNull()
  })

  it('leaves a scroll up or down alone', async () => {
    await open()
    const event = new WheelEvent('wheel', { deltaY: 30, bubbles: true, cancelable: true })
    await act(async () => void mine().dispatchEvent(event))
    expect(event.defaultPrevented).toBe(false)
  })
})
