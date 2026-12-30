// @vitest-environment jsdom
/** Settings › Labs, and the two places it can put what a Bot is doing. */
import { act } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { labs } from '@/model/settings/labs'
import { openPage, type Page } from './openPage'

afterEach(() => labs.setStatusPlace('name'))

const capsule = () => document.querySelector<HTMLElement>('[data-slot=status-capsule]')
const row = () => document.querySelector<HTMLElement>('[data-slot=status-row]')
async function wait(page: Page, isSo: () => boolean) {
  for (let tries = 0; tries < 80 && !isSo(); tries++) await page.settle(25)
  expect(isSo()).toBe(true)
}

describe('Settings › Labs', () => {
  it('has a menu for where a Bot’s status shows, and starts under its name', async () => {
    const page = await openPage('/settings/labs')
    await page.settle(10)
    expect(document.querySelector('[role=tab][data-state=active]')?.textContent).toBe('Labs')
    expect(page.text()).toContain('Show what a Bot is doing')
    expect(page.text()).toContain('Under its name')
    expect(labs.statusPlace).toBe('name')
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
  it('ends the chat, and keeps its place at rest', async () => {
    labs.setStatusPlace('row')
    const page = await openPage('/g/{gateway}/c/ops')
    await wait(page, () => row()?.dataset.status !== undefined)
    expect(capsule()).toBeNull()
    const rows = [...document.querySelectorAll('[data-row]')]
    expect(rows.at(-1)!.contains(row())).toBe(true)
    await act(async () => page.app.active!.thread('ops').stop())
    expect(row()).not.toBeNull()
  })

  it('leaves what waits on you to its card', async () => {
    labs.setStatusPlace('row')
    const page = await openPage('/g/{gateway}/c/forge')
    await wait(page, () => row() !== null)
    expect(row()!.textContent).toBe('')
  })
})

it('has neither unless it’s chosen', async () => {
  const page = await openPage('/g/{gateway}/c/ops')
  await page.settle(100)
  expect(capsule() ?? row()).toBeNull()
})
