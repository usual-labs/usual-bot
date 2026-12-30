/** What a message holds, and every chat's items in one list. */
import { describe, expect, it } from 'vitest'
import { ThreadState } from '@/model/chat/threadState'
import type { HistoryMessage } from '@/model/chat/transcriptItem'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { type LibraryItem, libraryContents, libraryMatches, libraryName, libraryRevision, scanMessage, spaceContents } from '@/model/library/library'
import { fold } from '@/model/search/messageSearch'

interface FakeThread {
  state: ThreadState
  hasFullHistory: boolean
  transcriptLoad: number
}

/** The parts of a gateway the Library reads: its chats, each loaded whole unless a test says otherwise. */
function model(chats: [Contact, HistoryMessage[]][], online = true) {
  const threads = new Map<string, FakeThread>(chats.map(([contact, history]) => [contact.id, { state: ThreadState.fromHistory(history, false), hasFullHistory: true, transcriptLoad: 0 }]))
  const fake = { linkState: { isOnline: online }, contacts: chats.map(([contact]) => contact), threads, room: () => null }
  return { model: fake as unknown as GatewayModel, threads }
}

function agent(id: string, minutesAgo: number): Contact {
  return { id, name: id[0].toUpperCase() + id.slice(1), kind: 'agent', lastActive: 1_800_000_000_000 - minutesAgo * 60_000 } as Contact
}

const said = (role: 'user' | 'assistant', text: string, timestamp?: number): HistoryMessage => ({ role, text, timestamp, reactions: [] }) as HistoryMessage

describe('What a message holds', () => {
  it('finds your attachments, and the Bot’s files and links', () => {
    const sent = scanMessage('Look at these\n@image:attachments/cat.png\n@file:attachments/notes.txt', true)
    expect(sent.map((item) => item.kind)).toEqual(['image', 'file'])
    expect(sent.map((item) => item.title)).toEqual(['cat.png', 'notes.txt'])

    const reply = scanMessage(
      [
        'The chart is ready, and [the dashboard](https://docs.example.com/stats) has more.',
        'MEDIA:/home/hermes/cache/cpu.png',
        'MEDIA:`/home/hermes/drafts/post one.md`',
        'Also see https://hermes.example.com/status.'
      ].join('\n'),
      false
    )
    expect(reply.map((item) => item.kind)).toEqual(['image', 'file', 'link', 'link'])
    expect(reply.map((item) => item.title)).toEqual(['cpu.png', 'post one.md', 'the dashboard', 'https://hermes.example.com/status'])
  })

  it('leaves out code, other kinds of address, and repeats', () => {
    const found = scanMessage(
      [
        '```',
        'curl https://hermes.example.com/inside-code',
        'MEDIA:/not/a/file.png',
        '```',
        'Run `open https://hermes.example.com/inline` or write to mailto:someone@example.com.',
        'https://docs.example.com/a and again https://docs.example.com/a'
      ].join('\n'),
      false
    )
    expect(found.map((item) => item.title)).toEqual(['https://docs.example.com/a'])
  })

  it('counts a file a widget shows, not a page it runs', () => {
    const found = scanMessage('::preview{file="/work/disk.html"}\n::preview{file="/work/report.pdf"}', false)
    expect(found.map((item) => item.title)).toEqual(['report.pdf'])
  })

  it('keeps a link’s closing bracket only when it opened one', () => {
    const found = scanMessage('(see https://docs.example.com/a) and https://en.example.com/wiki/Bot_(app)', false)
    expect(found.map((item) => item.address)).toEqual(['https://docs.example.com/a', 'https://en.example.com/wiki/Bot_(app)'])
  })
})

describe('The Library', () => {
  it('lists newest first, with where each came from', () => {
    const { model: gateway } = model([
      [agent('atlas', 60), [said('assistant', 'See https://docs.example.com/old', 1_000)]],
      [agent('ops', 1), [said('user', 'Here\n@image:attachments/rack.jpg', 2_000), said('assistant', 'Chart:\nMEDIA:/cache/cpu.png', 3_000)]]
    ])
    const { items } = libraryContents(gateway)
    expect(items.map((item) => item.title)).toEqual(['cpu.png', 'rack.jpg', 'https://docs.example.com/old'])
    expect(items.map((item) => item.contactId)).toEqual(['ops', 'ops', 'atlas'])
    expect(items.map((item) => item.author.kind)).toEqual(['agent', 'you', 'agent'])
    // A gateway file is read as the chat's Bot; a link needs no one.
    expect(items.map((item) => item.profile)).toEqual(['ops', 'ops', null])
  })

  it('names the chats not loaded in full, and says when it’s offline', () => {
    const { model: gateway, threads } = model([
      [agent('atlas', 1), [said('assistant', 'https://docs.example.com')]],
      [agent('ledger', 2), [said('assistant', 'Invoices are done.')]]
    ])
    threads.get('ledger')!.hasFullHistory = false
    expect(libraryContents(gateway).partial).toEqual(['ledger'])
    expect(libraryContents(gateway).isOffline).toBe(false)
    expect(libraryContents(model([], false).model).isOffline).toBe(true)
  })

  it('matches names and addresses, ignoring case and accents', () => {
    const address = 'https://docs.example.com/menu'
    const item = { title: 'Café menu', address, folded: fold(`Café menu ${address}`) } as LibraryItem
    expect(libraryMatches(item, 'cafe')).toBe(true)
    expect(libraryMatches(item, 'docs.example menu')).toBe(true)
    expect(libraryMatches(item, 'tea')).toBe(false)
    expect(libraryMatches(item, '  ')).toBe(true)
  })

  it('keeps what a chat had when it grows, and adds the new', () => {
    const first = [said('assistant', 'https://docs.example.com/one', 1_000), said('assistant', 'https://docs.example.com/two', 2_000)]
    const { model: gateway, threads } = model([[agent('atlas', 1), first]])
    expect(libraryContents(gateway).items).toHaveLength(2)
    const before = libraryRevision(gateway)
    threads.get('atlas')!.state = ThreadState.fromHistory([...first, said('assistant', 'MEDIA:/cache/three.png', 3_000)], false)
    expect(libraryRevision(gateway)).not.toBe(before)
    expect(libraryContents(gateway).items.map((item) => item.title)).toEqual(['three.png', 'https://docs.example.com/two', 'https://docs.example.com/one'])
  })
})

describe('A Bot’s Space', () => {
  it('has its own chat’s items, each once, where it was last named', () => {
    const ops = agent('ops', 1)
    const { model: gateway } = model([
      [ops, [said('assistant', 'MEDIA:/work/report.md', 100), said('assistant', 'MEDIA:/work/cpu.png', 200), said('assistant', 'MEDIA:/work/report.md', 300)]],
      [agent('forge', 2), [said('assistant', 'MEDIA:/work/other.md', 400)]]
    ])
    const space = spaceContents(gateway, ops)
    expect(space.items.map((item) => item.title)).toEqual(['report.md', 'cpu.png'])
    expect(space.items[0].date).toBe(libraryContents(gateway).items.filter((item) => item.contactId === 'ops')[0].date)
    expect([space.isPartial, space.isLoading]).toEqual([false, false])
  })

  it('says when older messages aren’t here, and follows only its own chat', () => {
    const [ops, forge] = [agent('ops', 1), agent('forge', 2)]
    const { model: gateway, threads } = model([
      [ops, [said('assistant', 'MEDIA:/work/report.md', 100)]],
      [forge, []]
    ])
    threads.get('ops')!.hasFullHistory = false
    expect(spaceContents(gateway, ops).isPartial).toBe(true)
    const before = libraryRevision(gateway, ops)
    threads.get('forge')!.state = ThreadState.fromHistory([said('assistant', 'Done', 200)], false)
    expect(libraryRevision(gateway, ops)).toBe(before)
    threads.get('ops')!.state = ThreadState.fromHistory([said('assistant', 'Done', 200), said('assistant', 'Again', 300)], false)
    expect(libraryRevision(gateway, ops)).not.toBe(before)
  })

  it('calls a voice memo that, not by the name its tool gave the file', () => {
    expect(['tts_20261102_071502_118204.wav', 'tts-notes.wav'].map((title) => libraryName({ title }))).toEqual(['Voice memo', 'tts-notes.wav'])
  })
})
