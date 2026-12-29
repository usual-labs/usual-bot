// @vitest-environment jsdom
/** A chat's days and your messages, in a phone's Go To. */
import { watchFor } from './browser'
import { act } from 'react'
import { describe, expect, it } from 'vitest'
import { nameOf, openPage, type Page } from './openPage'

const dialog = () => document.querySelector<HTMLElement>('[role=dialog]')
const loaded = async (page: Page) => {
  for (let tries = 0; !document.querySelector('article[data-mine]') && tries < 50; tries++) await page.settle(20)
}

describe('a chat’s outline', () => {
  it('is Go To on a phone', async () => {
    const page = await openPage('/g/{gateway}/c/forge', { phone: true })
    await loaded(page)
    await page.press('More')
    const item = [...document.querySelectorAll('[role=menuitem]')].find((entry) => nameOf(entry) === 'Go To')!
    await act(async () => void item.dispatchEvent(new MouseEvent('click', { bubbles: true })))
    await page.settle(50)
    expect(dialog()?.textContent).toContain('Start of the day')
    const mine = [...dialog()!.querySelectorAll('button')].find((button) => nameOf(button).startsWith('Your message: '))!
    const outlined = watchFor(() => document.querySelector('.found-row') !== null)
    await act(async () => mine.click())
    await page.settle(50)
    expect(dialog()).toBeNull()
    expect(outlined()).toBe(true)
  })
})
