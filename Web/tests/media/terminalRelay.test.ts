/** A shell in a window of its own: the main window runs it, and moving it stops nothing. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createDemoApp } from '@/demo'
import type { AppModel } from '@/model/AppModel'
import type { PageChannel } from '@/model/gateway/otherPages'
import { panesOf } from '@/model/pane/panes'
import { mediaHub } from '@/model/screen/mediaHub'
import { findShell, hostShells } from '@/model/terminal/terminalRelay'
import type { AppInfo } from '@shared/api'

/** Two pages that hear each other, as a `BroadcastChannel` does: each hears the others, not itself. */
function channels() {
  const open = new Set<{ heard: (message: unknown) => void }>()
  return (): PageChannel => {
    const own = { heard: (_: unknown) => {} }
    open.add(own)
    return {
      say: (message) => [...open].filter((page) => page !== own).forEach((page) => page.heard(structuredClone(message))),
      onHeard: (handler) => void (own.heard = handler),
      close: () => void open.delete(own)
    }
  }
}

const info = { demo: true, gateways: [], version: '0.0.0', build: '0' } as unknown as AppInfo

describe('A shell in a window of its own', () => {
  let app: AppModel
  let stop: () => void
  let channel: () => PageChannel
  const name = () => ({ gatewayId: app.active!.id, contactId: 'forge', id: '1' })
  const shellHere = () => mediaHub(app).terminal(app.active!, app.active!.contact('forge')!, '1')

  beforeEach(() => {
    vi.useFakeTimers()
    app = createDemoApp(info, new URLSearchParams())
    app.start()
    channel = channels()
    stop = hostShells(app, channel())
  })
  afterEach(() => {
    stop()
    app.stop()
    vi.useRealTimers()
  })

  it('shows what the shell printed, and types into it', async () => {
    shellHere().send('before')
    const shell = await findShell(name(), channel())
    expect(shell?.connection).toEqual({ kind: 'live' })
    expect(shell?.text).toBe(shellHere().text)
    shell?.send(' after')
    expect(shellHere().text).toContain('before after')
    expect(shell?.text).toContain('before after')
  })

  it('ends with its window, but not when the window reloads or the tab moves back', async () => {
    const running = shellHere()
    const moved = await findShell(name(), channel())
    moved?.leave(false)
    vi.advanceTimersByTime(60_000)
    expect(shellHere()).toBe(running)

    const reloading = await findShell(name(), channel())
    reloading?.leave(true)
    const again = await findShell(name(), channel())
    vi.advanceTimersByTime(60_000)
    expect(shellHere()).toBe(running)

    again?.leave(true)
    vi.advanceTimersByTime(60_000)
    expect(shellHere()).not.toBe(running)
  })

  it('leaves the window to open its own when nobody runs it', async () => {
    expect(await findShell({ ...name(), gatewayId: 'another' }, channel())).toBeNull()
    stop()
    const asked = findShell(name(), channel())
    vi.advanceTimersByTime(1_000)
    expect(await asked).toBeNull()
  })

  it('ends with its tab', () => {
    const running = shellHere()
    const panes = panesOf(app.active!)
    panes.open('forge', { kind: 'terminal', id: '1' })
    panes.take('forge', 'terminal:1')
    expect(shellHere()).toBe(running)
    panes.open('forge', { kind: 'terminal', id: '1' })
    panes.close('forge', 'terminal:1')
    expect(shellHere()).not.toBe(running)
  })
})
