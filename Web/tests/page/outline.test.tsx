// @vitest-environment jsdom
/** A chat's days and your messages: the rail beside it (Labs) and a phone's Go To. */
import { watchFor } from './browser'
import { act } from 'react'
import { describe, expect, it } from 'vitest'
import { chatPreferences } from '@/features/settings/chatPreferences'
import { nameOf, openPage, type Page } from './openPage'

const rail = () => document.querySelector('[role=group][aria-label="Days and your messages"]')
const dialog = () => document.querySelector<HTMLElement>('[role=dialog]')
const loaded = async (page: Page) => {
  for (let tries = 0; !document.querySelector('article[data-mine]') && tries < 50; tries++) await page.settle(20)
}

describe('a chat’s outline', () => {
  it('is a rail only once Labs has it on', async () => {
    const page = await openPage('/g/{gateway}/c/forge')
    await loaded(page)
    expect(rail()).toBeNull()
    await act(async () => chatPreferences.set('showsOutline', true))
    const marks = [...rail()!.querySelectorAll('button')].map(nameOf)
    expect(marks[0]).toMatch(/^Go to /)
    expect(marks.some((name) => name.startsWith('Your message: '))).toBe(true)
    const outlined = watchFor(() => document.querySelector('.found-row article[data-mine]') !== null)
    await page.press(marks.find((name) => name.startsWith('Your message: '))!)
    expect(outlined()).toBe(true)
  })

  it('has its switch in Settings', async () => {
    const page = await openPage('/settings/general')
    expect(page.text()).toContain('Show an outline beside long chats')
  })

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
