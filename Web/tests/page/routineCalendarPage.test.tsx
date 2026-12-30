// @vitest-environment jsdom
/** The Routines page over the demo with its calendar on in Labs, and as it is without: the calendar, New Routine from it, and the Inbox beside its result. */
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { labs } from '@/model/settings/labs'
import { nameOf, openPage, type Page } from './openPage'

const region = (name: RegExp) => Array.from(document.querySelectorAll('section')).find((section) => name.test(section.getAttribute('aria-label') ?? document.getElementById(section.getAttribute('aria-labelledby') ?? '')?.textContent ?? ''))
const dialog = () => document.querySelector('[role=dialog]')

async function type(page: Page, box: HTMLTextAreaElement, words: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(box, words)
    box.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await page.settle()
}

beforeEach(() => labs.setRoutineCalendar(true))
afterEach(() => act(() => labs.setRoutineCalendar(false)))

describe('the Routines page', () => {
  it('is the list until the calendar is turned on in Labs, and changes at once', async () => {
    labs.setRoutineCalendar(false)
    const page = await openPage('/g/{gateway}/routines')
    await page.settle()
    const tabs = () => Array.from(document.querySelectorAll('[role=radio]')).map((tab) => tab.textContent!.replace(/ .*/, ''))
    expect(tabs()).toEqual(['List', 'Week', 'Inbox'])
    await act(async () => labs.setRoutineCalendar(true))
    expect(tabs()).toEqual(['Calendar', 'Inbox'])
    await act(async () => labs.setRoutineCalendar(false))
    expect(tabs()).toEqual(['List', 'Week', 'Inbox'])
  })

  it('has what runs often across the week, and paused ones below with their switch', async () => {
    const page = await openPage('/g/{gateway}/routines')
    await page.settle()
    const often = document.querySelector('[role=group][aria-label="All day"]')!
    expect(Array.from(often.querySelectorAll('button')).map(nameOf)).toEqual([expect.stringMatching(/^Watch the deploy queue, Ops, Every 30 minutes, Running now/)])
    expect(region(/^Paused/)?.textContent).toContain('Renew staging certificates')
    await page.press('Renew staging certificates'.replace(/^/, 'Open '))
    await page.settle()
    expect(dialog()?.textContent).toContain('Renew staging certificates')
    expect(dialog()?.querySelector('[role=switch]')?.getAttribute('aria-checked')).toBe('false')
  })

  it('goes on to the next week and back to this one', async () => {
    const page = await openPage('/g/{gateway}/routines')
    await page.settle()
    expect(page.button('Week before').disabled).toBe(true)
    await page.press('Week after')
    expect(Array.from(document.querySelectorAll('h3')).map(nameOf)).not.toContain('Today')
    await page.press('Today')
    expect(Array.from(document.querySelectorAll('h3')).map(nameOf)).toContain('Today')
  })

  it('starts a new routine from an empty place, asking whose it is', async () => {
    const page = await openPage('/g/{gateway}/routines')
    await page.settle()
    await page.press(/^New Routine, Tomorrow, afternoon$/)
    await page.settle()
    const bot = Array.from(dialog()!.querySelectorAll('button')).find((button) => button.textContent?.includes('Atlas'))!
    await act(async () => bot.click())
    await page.settle()
    expect(dialog()!.querySelector<HTMLInputElement>('input[type=time]')?.value).toBe('14:00')
    expect(dialog()!.textContent).toContain('Every week')
  })

  it('opens a result beside the Inbox, and keeps a reply you hadn’t sent', async () => {
    const page = await openPage('/g/{gateway}/routines?show=inbox')
    await page.settle(20)
    const papers = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-row-button]')).filter((row) => nameOf(row).includes('New papers'))
    await act(async () => papers[0]!.click())
    await page.settle(20)
    expect(dialog()).toBeNull()
    const pane = () => region(/^New papers on vector search$/)!
    expect(pane().textContent).toContain('Faster HNSW rebuilds')
    await type(page, pane().querySelector('textarea')!, 'Tell me more')
    await page.press(/Verify last night’s backups, from Ops/)
    await page.settle(20)
    expect(region(/^Verify last night’s backups$/)!.querySelector('textarea')!.value).toBe('')
    await act(async () => papers[0]!.click())
    await page.settle(20)
    expect(pane().querySelector('textarea')!.value).toBe('Tell me more')
    await page.press('Open Routine')
    expect(dialog()?.textContent).toContain('What to do')
  })
})
