/** Port of HermesKitTests/ShortcutTests.swift (what Siri and Shortcuts do), and ShareRanking's order. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createDemoApp } from '@/demo'
import { queuedMessage } from '@/model/chat/queuedMessage'
import { TranscriptItem } from '@/model/chat/transcriptItem'
import { mostMessagedFirst, ranked, type Ranking } from '@/model/share/shareRanking'
import { answerTo, askFromShortcut, isBehindUnsent, routinesForShortcut, runRoutineFromShortcut, sendFromShortcut, shortcutGateway, shortcutWords } from '@/model/shortcuts/shortcuts'
import type { AppInfo } from '@shared/api'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

const now = 1_780_000_000_000
const demo = () => {
  const app = createDemoApp({ demo: true, gateways: [], build: { version: '1.0', build: 1 } } as unknown as AppInfo, new URLSearchParams())
  app.start()
  return app
}
type Demo = ReturnType<typeof demo>
const idle = (app: Demo) =>
  app.active!.orderedContacts.find((contact) => {
    if (contact.kind !== 'agent') return false
    const thread = app.active!.thread(contact)
    return thread.canSend && !thread.state.isRunning && thread.queue.length === 0
  })!
/** What `work` comes to, with the clock run on. */
async function soon<Value>(work: Promise<Value>): Promise<Value> {
  let done = false
  void work.then(() => (done = true), () => (done = true))
  while (!done) await vi.advanceTimersByTimeAsync(250)
  return work
}
const item = (id: number, content: TranscriptItem['content'], date: number | null = null) => ({ id, content, date }) as TranscriptItem

describe('The answer to a shortcut', () => {
  it('is the words after your message, once nothing runs', () => {
    const since = { lastId: 1, at: now }
    const items = [
      item(0, { kind: 'user', text: 'Status?' }),
      item(1, { kind: 'assistant', text: 'Yesterday’s answer' }),
      item(2, { kind: 'user', text: 'Status?' }),
      item(3, { kind: 'activity', steps: [] }),
      item(4, { kind: 'assistant', text: 'All green.' }),
      item(5, { kind: 'assistant', text: 'Nothing to do.' })
    ]
    expect(answerTo('Status?', since, items, true, false)).toEqual({ kind: 'waiting' })
    expect(answerTo('Status?', since, items, false, false)).toEqual({ kind: 'answered', text: 'All green.\n\nNothing to do.' })
  })

  it('isn’t the one an earlier message with the same words got', () => {
    const items = [item(0, { kind: 'user', text: 'Status?' }, now - 3_600_000), item(1, { kind: 'assistant', text: 'Yesterday’s answer' }, now - 3_600_000)]
    expect(answerTo('Status?', { lastId: 1, at: now }, items, false, false)).toEqual({ kind: 'waiting' })
  })

  it('says why when there are no words', () => {
    const items = [item(0, { kind: 'user', text: 'Deploy' }), item(1, { kind: 'viewNotice', simple: 'Stopped', advanced: 'Interrupted' })]
    expect(answerTo('Deploy', { lastId: null, at: now }, items, false, false)).toEqual({ kind: 'none', notice: 'Stopped' })
    expect(answerTo('Deploy', { lastId: null, at: now }, items, false, true)).toEqual({ kind: 'none', notice: 'Interrupted' })
  })
})

describe('A shortcut', () => {
  it('sends, and says when it waits behind a reply', async () => {
    const app = demo()
    const bot = idle(app)
    expect(await soon(sendFromShortcut(app, { text: ' Hello ', chat: bot.id, gateway: null }))).toEqual({ name: bot.name, delivery: 'sent' })
    expect(await soon(sendFromShortcut(app, { text: 'And then?', chat: bot.id, gateway: 'demo-work' }))).toEqual({ name: bot.name, delivery: 'queued' })
    expect(app.active!.thread(bot).queue.map(({ text }) => text)).toEqual(['And then?'])
    app.stop()
  })

  it('hands back the demo’s answer', async () => {
    const app = demo()
    expect(await soon(askFromShortcut(app, { text: 'How’s it going?', chat: idle(app).id, gateway: null, advanced: false }, 25_000))).not.toBe('')
    app.stop()
  })

  it('says a slow answer will be in the chat', async () => {
    const app = demo()
    await expect(soon(askFromShortcut(app, { text: 'How’s it going?', chat: idle(app).id, gateway: null, advanced: false }, 100))).rejects.toThrow('is still replying')
    app.stop()
  })

  it('is refused for what isn’t here', async () => {
    const app = demo()
    const send = (text: string, chat: string, gateway: string | null) => soon(sendFromShortcut(app, { text, chat, gateway }))
    await expect(send('  ', 'ops', null)).rejects.toThrow(shortcutWords.emptyMessage)
    await expect(send('Hi', 'gone', null)).rejects.toThrow(shortcutWords.noSuchChat)
    await expect(send('Hi', 'scout', 'demo-home')).rejects.toThrow('That’s on your other gateway, Home.')
    await expect(send('Hi', 'scout', 'gone')).rejects.toThrow(shortcutWords.otherGateway(null))
    await expect(soon(askFromShortcut(app, { text: 'Hi', chat: 'room:launch', gateway: null, advanced: false }, 1_000))).rejects.toThrow('is a room')
    expect(() => shortcutGateway({ active: null, signedIn: [] }, null)).toThrow(shortcutWords.signedOut)
    app.stop()
  })

  it('knows a message that’s behind one that didn’t send', () => {
    const queue = [queuedMessage('a', 'Earlier', { outbox: 'failed' }), queuedMessage('b', 'From Siri', { outbox: 'waiting' })]
    expect(isBehindUnsent('From Siri', queue)).toBe(true)
    expect(isBehindUnsent('From Siri', [queuedMessage('c', 'From Siri')])).toBe(false)
  })

  it('lists the Bots’ routines and runs one', async () => {
    const app = demo()
    const routines = await soon(routinesForShortcut(app))
    expect(routines.length).toBeGreaterThan(0)
    const [first] = routines
    expect(await soon(runRoutineFromShortcut(app, { routine: first.id, chat: first.bot, gateway: 'demo-work' }, 1_000, 100))).toBe(first.name)
    await expect(soon(runRoutineFromShortcut(app, { routine: 'gone', chat: first.bot, gateway: null }, 1_000, 100))).rejects.toThrow(shortcutWords.noSuchRoutine)
    app.stop()
  })
})

describe('The share sheet’s order', () => {
  const chats = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
  const day = 24 * 3_600_000

  it('is the ones you message most, and gives way with time', () => {
    let ranking: Ranking = {}
    for (let times = 0; times < 3; times++) ranking = ranked(ranking, 'c', now - 60 * day)
    ranking = ranked(ranking, 'b', now)
    expect(mostMessagedFirst(chats, ranking, now).map(({ id }) => id)).toEqual(['b', 'c', 'a'])
    expect(mostMessagedFirst(chats, ranking, now - 59 * day).map(({ id }) => id)).toEqual(['c', 'b', 'a'])
    // Two messages' worth of silence, and it's forgotten.
    expect(Object.keys(ranked(ranking, 'a', now + 120 * day))).toEqual(['a'])
  })

  it('counts what you send', async () => {
    const app = demo()
    const sent: string[] = []
    app.active!.events.on('sent', (id) => sent.push(id))
    await soon(sendFromShortcut(app, { text: 'Hello', chat: 'ops', gateway: null }))
    await soon(sendFromShortcut(app, { text: 'Hello all', chat: 'room:launch', gateway: null }))
    expect(sent).toEqual(['ops', 'room:launch'])
    app.stop()
  })
})
