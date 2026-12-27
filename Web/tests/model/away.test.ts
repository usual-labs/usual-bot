/** Port of HermesKitTests/AwayTests.swift: a chat on screen isn't being read once you've left the page alone. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createDemoApp } from '@/demo'
import { watchAway } from '@/model/gateway/away'
import type { AppInfo } from '@shared/api'

const idle = vi.hoisted(() => ({ seconds: 0 }))
vi.mock('@/lib/idle', () => ({ idleSeconds: () => idle.seconds, watchIdle: () => undefined }))

const info = { demo: true, gateways: [], build: { version: '1.0', build: 1 } } as unknown as AppInfo

function chatOnScreen() {
  const app = createDemoApp(info, new URLSearchParams())
  app.start()
  const model = app.active!
  const contact = model.contacts.find((candidate) => candidate.id === 'forge')!
  model.openThread(contact)
  model.setVisibleContact('forge')
  const away = watchAway(model)
  return { model, thread: model.thread(contact), stop: () => (away.stop(), app.stop()), look: away.look }
}

beforeEach(() => {
  idle.seconds = 0
  vi.useFakeTimers()
})
afterEach(() => vi.useRealTimers())

describe('a page left alone', () => {
  it('stops reading the chat on screen after two minutes, and reads it at the first input', () => {
    const { model, thread, stop } = chatOnScreen()
    expect(model.isShown('forge')).toBe(true)
    idle.seconds = 119
    vi.advanceTimersByTime(5_000)
    expect(thread.isVisible).toBe(true)
    idle.seconds = 121
    vi.advanceTimersByTime(5_000)
    expect(model.isUserAway).toBe(true)
    expect(thread.isVisible).toBe(false)
    // Still the chat on screen: coming back reads it, and the NEW line stays.
    expect(model.visibleContactId).toBe('forge')
    idle.seconds = 0
    vi.advanceTimersByTime(1_000)
    expect(thread.isVisible).toBe(true)
    stop()
  })

  it('counts as left at once while it’s covered', () => {
    const app = createDemoApp(info, new URLSearchParams())
    app.start()
    const model = app.active!
    let covered = false
    const away = watchAway(model, () => covered)
    expect(model.isUserAway).toBe(false)
    covered = true
    away.look()
    expect(model.isUserAway).toBe(true)
    away.stop()
    // Nothing watches any more: the page isn't left away for good.
    expect(model.isUserAway).toBe(false)
    app.stop()
  })
})
