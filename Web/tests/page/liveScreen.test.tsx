// @vitest-environment jsdom
/** Settings › Labs › Show a Bot’s screen in its chat. */
import { afterEach, expect, it } from 'vitest'
import { labs } from '@/model/settings/labs'
import { openPage } from './openPage'

afterEach(() => labs.setLiveScreen(false))

const card = () => document.querySelector<HTMLElement>('[data-slot=live-screen]')

it('leaves the ask over the message box until it’s turned on', async () => {
  const page = await openPage('/g/demo-home/c/errands')
  await page.settle(100)
  expect(card()).toBeNull()
  expect(page.has('Tell Errands to Carry On')).toBe(true)
})

it('asks in the chat, shows the screen while the Bot carries on, and goes with its reply', async () => {
  labs.setLiveScreen(true)
  const page = await openPage('/g/demo-home/c/errands')
  const until = async (isSo: () => boolean) => {
    for (let tries = 0; tries < 120 && !isSo(); tries++) await page.settle(100)
    expect(isSo()).toBe(true)
  }
  await until(() => card()?.dataset.asks === '')
  expect(page.text()).toContain('Action needed')
  expect(page.has('Tell Errands to Carry On')).toBe(false)
  // After what's been said: only the row for what the Bot is doing is under it, empty while it waits on you.
  const [last, status] = [...document.querySelectorAll('[data-row]')].slice(-2)
  expect(last!.contains(card())).toBe(true)
  expect(status!.textContent).toBe('')
  await page.press('I’m Done')
  await until(() => card() !== null && card()!.dataset.asks === undefined)
  expect(page.has('Open Errands’s Computer')).toBe(true)
  await until(() => page.text().includes('the order is placed'))
  expect(card()).toBeNull()
})

it('can be skipped', async () => {
  labs.setLiveScreen(true)
  const page = await openPage('/g/demo-home/c/errands')
  await page.settle(200)
  await page.press('Skip')
  expect(card()).toBeNull()
})
