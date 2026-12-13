/**
 * The installed app's ways in (src/model/share, src/features/installed): the icon's shortcuts, a
 * share taken from what sw.js kept, putting it in a chat's message box, and when a reply lands.
 */
import { describe, expect, it } from 'vitest'
import type { AppInfo } from '@shared/api'
import { createDemoApp } from '@/demo'
import { replyCount, replyLanded } from '@/features/installed/AppEntries'
import { putInChat } from '@/features/installed/SendToSheet'
import { composerState } from '@/features/composer/composerState'
import { parseLaunch, sharedText, shareRefusal, shareTextLimit, takeShared } from '@/model/share/shared'

const info: AppInfo = { build: { version: '1.0', build: 0, commit: 'test' }, demo: true, gateways: [], allowedGateways: [] }

function cacheStorage(entries: Record<string, Response>) {
  const store = new Map(Object.entries(entries))
  return {
    store,
    open: async () =>
      ({
        match: async (key: string) => store.get(key)?.clone(),
        keys: async () => [...store.keys()].map((key) => new Request(`https://bot.example.com${key}`)),
        delete: async (key: Request) => store.delete(new URL(key.url).pathname)
      }) as unknown as Cache
  }
}

describe('the icon’s shortcuts and shares', () => {
  it('reads what the page was opened for', () => {
    expect(parseLaunch('?open=waiting')).toEqual({ kind: 'waiting' })
    expect(parseLaunch('?open=new')).toEqual({ kind: 'new' })
    expect(parseLaunch('?share=1')).toEqual({ kind: 'share' })
    expect(parseLaunch('?open=settings')).toBeNull()
    expect(parseLaunch('')).toBeNull()
  })

  it('makes one message of a title, text and link, without saying any twice', () => {
    expect(sharedText({ title: 'Docs search', text: 'Worth a look', url: 'https://hermes.example.com/docs' })).toBe('Docs search\nWorth a look\nhttps://hermes.example.com/docs')
    expect(sharedText({ title: 'Docs', text: 'Docs search https://hermes.example.com/docs', url: 'https://hermes.example.com/docs' })).toBe('Docs search https://hermes.example.com/docs')
    expect(sharedText({ text: 'x'.repeat(shareTextLimit + 10) })).toHaveLength(shareTextLimit)
  })

  it('takes a recent share once, with its files', async () => {
    const now = Date.now()
    const storage = cacheStorage({
      '/__usualbot/shared': new Response(JSON.stringify({ text: 'Notes', files: [{ name: 'notes.md', type: 'text/markdown' }], at: now - 1_000 })),
      '/__usualbot/shared/0': new Response('# Notes')
    })
    const item = await takeShared(storage, now)
    expect(item?.text).toBe('Notes')
    expect(item?.files.map((file) => [file.name, file.type])).toEqual([['notes.md', 'text/markdown']])
    expect(await item?.files[0].text()).toBe('# Notes')
    expect(storage.store.size).toBe(0)
    expect(await takeShared(storage, now)).toBeNull()
  })

  it('drops an old share', async () => {
    const now = Date.now()
    const storage = cacheStorage({ '/__usualbot/shared': new Response(JSON.stringify({ text: 'Old', files: [], at: now - 3_600_000 })) })
    expect(await takeShared(storage, now)).toBeNull()
    expect(storage.store.size).toBe(0)
  })

  it('sends files to Bots only', () => {
    const file = new File(['a'], 'a.txt')
    expect(shareRefusal({ text: '', files: [file] }, { kind: 'room' })).toBe('Rooms take text and links only. Pick a Bot to send files.')
    expect(shareRefusal({ text: 'Hi', files: [] }, { kind: 'room' })).toBeNull()
    expect(shareRefusal({ text: '', files: [file] }, { kind: 'agent' })).toBeNull()
  })

  it('puts it in the chat’s message box after what’s there', async () => {
    const app = createDemoApp(info, new URLSearchParams())
    app.start()
    const work = app.active!
    const atlas = work.contact('atlas')!
    work.drafts.setText('atlas', 'Before')
    await putInChat(work, atlas, { text: 'Shared', files: [new File(['a'], 'a.txt', { type: 'text/plain' })] })
    expect(work.drafts.text('atlas')).toBe('Before\n\nShared')
    expect(composerState(work.id, 'atlas').attachments.map((file) => file.name)).toEqual(['a.txt'])
  })
})

describe('a reply landing', () => {
  it('taps for one more message in the same chat, not for a reload or another chat', () => {
    const at = (chat: string, load: number, replies: number) => ({ chat, load, replies })
    expect(replyLanded(at('forge', 1, 3), at('forge', 1, 4))).toBe(true)
    expect(replyLanded(at('forge', 1, 3), at('forge', 2, 9))).toBe(false)
    expect(replyLanded(at('forge', 1, 3), at('atlas', 1, 4))).toBe(false)
    expect(replyLanded(null, at('forge', 1, 4))).toBe(false)
  })

  it('counts nothing with no chat on screen', () => {
    const app = createDemoApp(info, new URLSearchParams())
    app.start()
    expect(replyCount(app.active!)).toBeNull()
  })
})
