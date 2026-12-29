// @vitest-environment jsdom
/** The Mac app's update in the page: the card, going back from a stopped version, and Later. */
import './browser'
import { desk } from './desktopBridge'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeEach, describe, expect, it } from 'vitest'
import { MacGoBack } from '@/features/sidebar/MacUpdateCard'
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
  expect(card()).not.toBeNull()
})

describe('an update that’s ready', () => {
  it('has a card with what’s new, and restarts when you say so', async () => {
    await openPage('/g/{gateway}')
    await desk.fire('onUpdate', { state: 'downloading', version: '0.24.1' })
    expect(card()).toBeNull()
    await desk.fire('onUpdate', newer)
    expect(card()?.textContent).toBe('Usual Bot 0.24.1 is readyFaster chat listLaterRestart')
    await press(card()!, 'Restart')
    expect(restarts()).toBe(1)
  })

  it('waits after Later, until you look for one yourself', async () => {
    await openPage('/g/{gateway}')
    await desk.fire('onUpdate', newer)
    await press(card()!, 'Later')
    expect(card()).toBeNull()
    expect(restarts()).toBe(0)
    // Check for Updates says it again.
    await desk.fire('onUpdate', newer)
    expect(card()).not.toBeNull()
  })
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
