/**
 * What Usual Bot's pages in one browser tell each other: a chat in a window of its own beside the main one.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDemoApp } from '@/demo'
import { chatKey, followOtherPages, OtherPages, type PageChannel } from '@/model/gateway/otherPages'
import { NotificationCenter } from '@/model/notifications/center'
import { memoryStore, NotificationChoices } from '@/model/notifications/choices'
import type { AppInfo } from '@shared/api'

const info = { demo: true, gateways: [], build: { version: '1.0', build: 1 } } as unknown as AppInfo

/** A browser's channel: each page hears the others, not itself. */
function browser() {
  const pages = new Set<(message: unknown) => void>()
  return (): PageChannel => {
    let mine: (message: unknown) => void = () => undefined
    return {
      say: (message) => [...pages].filter((other) => other !== mine).forEach((other) => other(structuredClone(message))),
      onHeard: (handler) => pages.add((mine = handler)),
      close: () => pages.delete(mine)
    }
  }
}

function twoWindows() {
  const channel = browser()
  const main = new OtherPages('main')
  const own = new OtherPages('own')
  main.start(false, channel())
  own.start(true, channel())
  return { main, own }
}

afterEach(() => vi.useRealTimers())

describe('pages of one browser', () => {
  it('know each other, whichever opened first', () => {
    const { main, own } = twoWindows()
    expect([main.hasMain, own.hasMain]).toEqual([false, true])
    own.tell(true, chatKey('gw', 'forge'), Date.now())
    expect(main.anotherIsFront).toBe(true)
    expect(main.isReading('gw', 'forge')).toBe(true)
    expect(main.isReading('gw', 'atlas')).toBe(false)
    expect(main.readingOn('gw')).toEqual(['forge'])
    own.stop()
    expect(main.isReading('gw', 'forge')).toBe(false)
  })

  it('know whether it’s you who took over a Bot’s computer in another', () => {
    const { main, own } = twoWindows()
    own.watches('aaa', null)
    expect([main.isYou('aaa'), own.isYou('aaa'), main.isYou('someone')]).toEqual([true, false, false])
    // The picture connected again, as someone new.
    own.watches('bbb', 'aaa')
    expect([main.isYou('aaa'), main.isYou('bbb')]).toEqual([false, true])
    own.stop()
    expect(main.isYou('bbb')).toBe(false)
  })

  it('stop counting one that went without a word', () => {
    vi.useFakeTimers()
    const { main, own } = twoWindows()
    own.tell(true, chatKey('gw', 'forge'), Date.now())
    vi.advanceTimersByTime(30_000)
    expect([main.anotherIsFront, main.isReading('gw', 'forge')]).toEqual([false, false])
    expect(own.hasMain).toBe(true)
    vi.advanceTimersByTime(150_000)
    expect(own.hasMain).toBe(false)
  })

  it('count input in any of them as you being there', () => {
    vi.useFakeTimers()
    const { main, own } = twoWindows()
    own.tell(true, null, Date.now() - 3_000)
    expect(main.idleSeconds(500)).toBe(3)
    expect(main.idleSeconds(1)).toBe(1)
  })

  it('open an address in the main one', () => {
    const { main, own } = twoWindows()
    const opened: string[] = []
    main.onOpen((path) => opened.push(path))
    own.onOpen((path) => opened.push(`own ${path}`))
    expect(own.openInMain('/g/gw/c/atlas')).toBe(true)
    expect(opened).toEqual(['/g/gw/c/atlas'])
    main.stop()
    expect(own.openInMain('/settings')).toBe(false)
  })
})

describe('a chat read in a window of its own', () => {
  it('isn’t unread in the main one', () => {
    const { main, own } = twoWindows()
    const app = createDemoApp(info, new URLSearchParams())
    app.start()
    const model = app.active!
    const thread = model.thread(model.contact('forge')!)
    const stop = followOtherPages(model, main)
    thread.unreadCount = 2
    own.tell(true, chatKey(model.id, 'forge'), Date.now())
    expect(thread.unreadCount).toBe(0)
    // Marked unread there, it stays so until it's opened.
    thread.markUnread()
    own.tell(false, chatKey(model.id, 'forge'), Date.now())
    expect(thread.isMarkedUnread).toBe(true)
    stop()
    app.stop()
  })

  it('counts as read beside the window in front, not behind another app', () => {
    const { main, own } = twoWindows()
    const app = createDemoApp(info, new URLSearchParams())
    app.start()
    const model = app.active!
    model.setVisibleContact('forge')
    const stop = followOtherPages(model, main)
    model.isFocused = false
    own.tell(true, null, Date.now())
    expect(model.isShown('forge')).toBe(true)
    own.tell(false, null, Date.now())
    expect(model.isShown('forge')).toBe(false)
    expect(model.isOnScreen('forge')).toBe(true)
    stop()
    app.stop()
  })

  it('isn’t notified by either window, and only the main one says the rest', async () => {
    const { main, own } = twoWindows()
    const posted: string[] = []
    const windowOf = (pages: OtherPages, name: string) => {
      const app = createDemoApp(info, new URLSearchParams())
      app.start()
      const center = new NotificationCenter(app, { choices: new NotificationChoices(memoryStore()), pages, presenceSender: () => ({ send: async () => undefined }) })
      center.start()
      center.events.on('inTab', ({ contact }) => posted.push(`${name} ${contact.id}`))
      return app.active!
    }
    const models = [windowOf(main, 'main'), windowOf(own, 'own')]
    own.tell(true, chatKey(models[0].id, 'forge'), Date.now())
    for (const id of ['forge', 'ops']) for (const model of models) model.events.emit('alert', { contact: model.contact(id)!, alert: { id, kind: 'message', preview: 'Done' } })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(posted).toEqual(['main ops'])
  })
})
