// @vitest-environment jsdom
/**
 * The message box and the call in it.
 */
import { act } from 'react'
import { describe, expect, it } from 'vitest'
import { openPage } from './openPage'

const boxButtons = () => Array.from(document.querySelectorAll('[data-slot=message-box] button')).map((button) => button.getAttribute('aria-label'))

describe('the message box on a wide page', () => {
  it('has the mic in its corner, no call button, and Send once there are words', async () => {
    const page = await openPage('/g/{gateway}/c/scribe')
    expect(boxButtons()).toEqual(['Attach', 'Dictate with your gateway'])
    await page.type('Hello')
    expect(boxButtons()).toEqual(['Attach', 'Dictate with your gateway', 'Send'])
  })

  it('keeps Stop in the corner while a reply runs, with a draft or without', async () => {
    const page = await openPage('/g/{gateway}/c/ops')
    expect(page.app.active!.thread('ops').state.isRunning).toBe(true)
    expect(boxButtons()).toEqual(['Attach', 'Dictate with your gateway', 'Stop'])
    await page.type('And the logs too')
    expect(boxButtons()).toEqual(['Attach', 'Dictate with your gateway', 'Queue', 'Send', 'Stop'])
  })

  it('opens the draft in the larger editor, which edits and sends the same words', async () => {
    const page = await openPage('/g/{gateway}/c/scribe')
    await page.type('First line')
    page.box().focus()
    await page.key(page.box(), 'e', { code: 'KeyE', metaKey: true, altKey: true, ctrlKey: false })
    const editor = () => document.querySelector<HTMLElement>('[data-draft-editor]')
    // jsdom's keyboard isn't an Apple one: Ctrl+Alt+E.
    if (!editor()) await page.key(page.box(), 'e', { code: 'KeyE', ctrlKey: true, altKey: true })
    expect(editor()?.querySelector('textarea')?.value).toBe('First line')
    await page.press('Close')
    expect(editor()).toBeNull()
    expect(page.box().value).toBe('First line')
  })
})

describe('the message box on a phone', () => {
  it('has the mic in the empty box, and Send beside it once there are words', async () => {
    const page = await openPage('/g/{gateway}/c/scribe', { phone: true })
    expect(boxButtons()).toEqual(['Attach', 'Dictate with your gateway'])
    await page.type('Hello')
    expect(boxButtons()).toEqual(['Attach', 'Dictate with your gateway', 'Send'])
  })
})

describe('a call', () => {
  // A phone's page has it in the ⋯ of its header.
  const call = async (page: Awaited<ReturnType<typeof openPage>>) => {
    await page.press('More')
    const item = [...document.querySelectorAll('[role=menuitem]')].find((entry) => entry.textContent?.startsWith('Voice Call'))!
    await act(async () => void item.dispatchEvent(new MouseEvent('click', { bubbles: true })))
  }

  it('is a tray in the box, with no mic beside it, and leaves its line in the chat when it ends', async () => {
    const page = await openPage('/g/{gateway}/c/scribe', { phone: true })
    await call(page)
    await page.settle(50)
    const tray = document.querySelector('[data-slot=message-box] [data-slot=call-tray]')
    expect(tray).not.toBeNull()
    expect(boxButtons()).toEqual(['Call settings', 'Mute', 'End call', 'Attach', 'Send'])
    await page.press('Mute')
    expect(boxButtons()).toContain('Unmute')
    for (let tries = 0; tries < 40 && !document.querySelector('[role=timer]')?.getAttribute('aria-label')?.startsWith('Call time'); tries++) await page.settle(50)
    const notes = () => page.app.active!.thread('scribe').state.items.filter((item) => item.content.kind === 'voiceCall').length
    const before = notes()
    await page.press('End call')
    await page.settle(300)
    expect(document.querySelector('[data-slot=call-tray]')).toBeNull()
    expect(notes()).toBe(before + 1)
    expect(boxButtons()).toEqual(['Attach', 'Dictate with your gateway'])
  })

  it('ends when you go to another chat', async () => {
    const page = await openPage('/g/{gateway}/c/scribe', { phone: true })
    await call(page)
    await page.settle(50)
    await page.press('Chats')
    await page.settle(300)
    expect(page.text()).not.toContain('Connecting…')
    const { currentCall } = await import('@/features/voice/currentCall')
    expect(currentCall.session).toBeNull()
  })
})
