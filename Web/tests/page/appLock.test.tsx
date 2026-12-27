// @vitest-environment jsdom
/** The page's cover while Usual Bot Desktop is locked (UsualUI/AppLockCover.swift). */
import './browser'
import { desk } from './desktopBridge'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { AppLockCover } from '@/features/lock/AppLockCover'
import { openPage } from './openPage'

const cover = () => document.querySelector<HTMLElement>('[aria-label="Usual Bot is locked"]')

afterEach(() => desk.fire('lock', desk.lock))

async function covered() {
  const page = await openPage('/g/{gateway}/c/forge')
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  await act(async () => root.render(<AppLockCover />))
  return { page, end: () => act(() => root.unmount()) }
}

describe('while the app is locked', () => {
  it('the page is covered, and what’s beneath takes no clicks or keys', async () => {
    const { page, end } = await covered()
    expect(cover()).toBeNull()
    await desk.fire('lock', { ...desk.lock, isOn: true, isLocked: true })
    expect(cover()?.textContent).toBe('Unlock')
    expect(document.activeElement?.textContent).toBe('Unlock')
    const beneath = [...document.body.children].filter((element) => element !== cover())
    expect(beneath.length).toBeGreaterThan(0)
    expect(beneath.every((element) => element.hasAttribute('inert'))).toBe(true)
    // ⌘K would open Search over it.
    await page.key(window, 'k', { code: 'KeyK', metaKey: true, ctrlKey: true })
    expect(document.querySelector('[role=dialog]:not([aria-label="Usual Bot is locked"])')).toBeNull()
    // Something that opens meanwhile, such as a notice, is covered too.
    const late = document.body.appendChild(document.createElement('div'))
    await page.settle(10)
    expect(late.hasAttribute('inert')).toBe(true)
    cover()!.querySelector('button')!.click()
    expect(desk.did).toContainEqual(['unlock', undefined])
    await desk.fire('lock', desk.lock)
    expect(cover()).toBeNull()
    expect([...document.body.children].some((element) => element.hasAttribute('inert'))).toBe(false)
    end()
  })

  it('the chat on screen isn’t being read', async () => {
    const { page, end } = await covered()
    const gateway = page.app.active!
    expect(gateway.isUserAway).toBe(false)
    await desk.fire('lock', { ...desk.lock, isOn: true, isLocked: true })
    expect(gateway.isUserAway).toBe(true)
    expect(gateway.isShown('forge')).toBe(false)
    await desk.fire('lock', desk.lock)
    expect(gateway.isUserAway).toBe(false)
    end()
  })

  it('says when this Mac has nothing to ask for', async () => {
    const { end } = await covered()
    await desk.fire('lock', { ...desk.lock, isOn: true, isLocked: true, canAsk: false })
    expect(cover()?.textContent).toContain('This Mac has no login password, so Unlock doesn’t ask.')
    end()
  })
})
