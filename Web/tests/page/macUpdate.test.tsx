// @vitest-environment jsdom
/** The Mac app's update in the page: the window that asks, the card after Not Now, the gateway's part, and going back from a stopped version. */
import './browser'
import { desk } from './desktopBridge'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MacGoBack } from '@/features/sidebar/MacUpdateCard'
import { MacUpdateScreen } from '@/features/updating/UpdateScreen'
import * as idleTime from '@/lib/idle'
import { updateTimes, updateWait } from '@/model/checkup/updateWait'
import { openPage } from './openPage'

const newer = { state: 'ready' as const, version: '0.24.1', words: 'Faster chat list', isBack: false }
const older = { state: 'ready' as const, version: '0.24.0', words: 'Rooms', isBack: true }
const card = () => document.querySelector<HTMLElement>('section[aria-label^="Usual Bot 0.24"]')
const question = () => document.querySelector<HTMLElement>('[role=alertdialog]')
const restarts = () => desk.did.filter(([what]) => what === 'installUpdate').length
const press = (within: HTMLElement, name: string) => act(async () => [...within.querySelectorAll('button')].find((button) => button.textContent === name)!.click())

beforeEach(async () => {
  desk.did.length = 0
  await desk.fire('onUpdate', { state: 'none' })
})

it('one you looked for says it’s downloading, until it’s ready', async () => {
  await openPage('/g/{gateway}')
  const coming = () => [...document.querySelectorAll('[role=status]')].filter((line) => line.textContent?.startsWith('Downloading')).map((line) => line.textContent)
  await desk.fire('onUpdate', { state: 'downloading', version: '0.24.1' })
  expect(coming()).toEqual([])
  await desk.fire('onUpdate', { state: 'downloading', version: '0.24.1', isAsked: true })
  expect(coming()).toEqual(['Downloading Usual Bot 0.24.1…'])
  await desk.fire('onUpdate', newer)
  expect(coming()).toEqual([])
})

describe('an update that’s ready', () => {
  const full = () => [...document.querySelectorAll<HTMLElement>('[role=dialog]')].find((dialog) => dialog.textContent?.includes('Updat'))
  let idle = 0
  const open = async () => {
    vi.spyOn(idleTime, 'idleSeconds').mockImplementation(() => idle)
    const page = await openPage('/g/{gateway}')
    const root = createRoot(document.body.appendChild(document.createElement('div')))
    await act(async () => root.render(<MacUpdateScreen app={page.app} />))
    stops.push(() => act(() => root.unmount()))
    return page
  }
  const stops: Array<() => void> = []
  beforeEach(() => {
    idle = 60
    updateTimes.caughtMs = 0
  })
  afterEach(() => {
    stops.splice(0).forEach((stop) => stop())
    vi.restoreAllMocks()
  })

  it('asks in the whole window, and restarts when you say so', async () => {
    const page = await open()
    await desk.fire('onUpdate', newer)
    expect(card()).toBeNull()
    expect(full()?.textContent).toBe('Update Usual BotUsual Bot 0.24.1 is ready. Use it now, or get it when you quit.Faster chat listNot NowUpdate')
    await press(full()!, 'Update')
    expect(full()?.textContent).toBe('Updating…Usual Bot starts again in a moment.')
    await page.settle(20)
    expect(restarts()).toBe(1)
  })

  it('waits while you’re using the window, unless you looked for it', async () => {
    idle = 3
    const page = await open()
    await desk.fire('onUpdate', newer)
    expect(full()).toBeUndefined()
    // Check for Updates says it again.
    await desk.fire('onUpdate', newer)
    expect(full()).toBeDefined()
    await press(full()!, 'Not Now')
    await page.settle(20)
    expect(full()).toBeUndefined()
  })

  it('waits in the sidebar after Not Now', async () => {
    const page = await open()
    await desk.fire('onUpdate', newer)
    await press(full()!, 'Not Now')
    expect(card()?.textContent).toBe('Usual Bot 0.24.1 is readyUpdate')
    expect(restarts()).toBe(0)
    await press(card()!, 'Update')
    await page.settle(20)
    expect(restarts()).toBe(1)
  })
})

it('after the app starts again, says what the gateway is doing until you go to your chats', async () => {
  const page = await openPage('/g/{gateway}')
  const root = createRoot(document.body.appendChild(document.createElement('div')))
  await act(async () => root.render(<MacUpdateScreen app={page.app} />))
  const shown = () => document.querySelector('[role=dialog]')?.textContent
  await act(async () => updateWait.showDemo('restarting'))
  expect(shown()).toBe('Hermes is restartingUsually under a minute.Go to Chats')
  await act(async () => updateWait.showDemo('failed'))
  expect(shown()).toMatch(/^Your gateway didn’t updateHermes hasn’t come back yet.*Go to ChatsTry Again$/)
  await press(document.querySelector<HTMLElement>('[role=dialog]')!, 'Go to Chats')
  expect(shown()).toBeUndefined()
  act(() => root.unmount())
})

it('a stopped version asks to go back, without a card', async () => {
  await openPage('/g/{gateway}')
  const root = createRoot(document.body.appendChild(document.createElement('div')))
  await act(async () => root.render(<MacGoBack />))
  await desk.fire('onUpdate', older)
  expect(card()).toBeNull()
  expect(question()?.textContent).toBe('This version has a problemUsual Bot 0.24.0 is ready to come back. Restart now, or it comes back the next time you quit.LaterGo Back')
  await press(question()!, 'Later')
  expect(question()).toBeNull()
  expect(restarts()).toBe(0)
  await desk.fire('onUpdate', older)
  await press(question()!, 'Go Back')
  expect(restarts()).toBe(1)
  act(() => root.unmount())
})
