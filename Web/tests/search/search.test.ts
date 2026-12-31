/**
 * What a search finds in the chats and rooms this browser holds, the gateway's snippets, asking the gateway
 * for older history, and opening a message it found.
 */
import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { makeDemoGateway } from '@/demo'
import { demoSearchResults } from '@/demo/search'
import { GatewayHTTPFailure } from '@/gateway/http'
import { pagePrompt } from '@/model/artifacts/pagePrompt'
import { type Contact, makeContact } from '@/model/contact'
import { GatewayModel } from '@/model/gateway/GatewayModel'
import type { HistoryMessage } from '@/model/chat/transcriptItem'
import { steerClose, steerOpen } from '@/model/chat/gatewayTurn'
import { OfflineCache } from '@/model/offline/OfflineCache'
import { contactFromRoom, parseRoomSummary } from '@/model/rooms/room'
import { gatewayHit, type GatewaySearchResult, parseSearchPage, parseSnippet, withoutSteerMarker } from '@/model/search/gatewaySearch'
import { messageSearcher } from '@/model/search/MessageSearcher'
import { fold, MessageSearch } from '@/model/search/messageSearch'
import { plainMessage } from '@/model/chat/attachment'
import { FakeLink, fakeHTTP, fakeSharedStore, TestThread } from '../model/fakes'

const made: GatewayModel[] = []
let databases = 0
afterEach(() => {
  for (const model of made.splice(0)) model.stop()
})

const message = (role: string, text: string, timestamp?: number): HistoryMessage => ({ role, text, timestamp, reactions: [] })

function setUp(chats: Array<[Contact, HistoryMessage[]]>, http = fakeHTTP({})) {
  const link = new FakeLink()
  link.set('online', null)
  const model = new GatewayModel({
    summary: { id: 'gw', name: 'Work', address: 'https://hermes.example.com', signedIn: true },
    makeLink: () => link,
    http,
    cache: new OfflineCache(`search-test-${databases++}`),
    sharedStore: fakeSharedStore(),
    makeThread: (context, id, cached) => new TestThread(context, id, cached)
  })
  made.push(model)
  model.contacts = chats.map(([contact]) => contact)
  for (const [contact, history] of chats) {
    const thread = model.thread(contact)
    thread.replaceTranscript(history)
    thread.hasFullHistory = true
    thread.hasEarlier = false
  }
  const searcher = messageSearcher(model)
  searcher.gatewaySearch.delayMs = 0
  return { model, link, searcher }
}

const agent = (id: string, minutesAgo: number, fields: Partial<Contact> = {}) =>
  makeContact({ id, name: id[0].toUpperCase() + id.slice(1), lastActive: 1_800_000_000_000 - minutesAgo * 60_000, ...fields })

describe('message search', () => {
  it('ignores case and accents, and needs every word in any order', () => {
    const { searcher } = setUp([[agent('atlas', 1), [message('user', 'Book the CAFÉ near the office'), message('assistant', 'Done: the café is booked for Friday.')]]])
    expect(searcher.hits('cafe')).toHaveLength(2)
    expect(searcher.hits('friday Café').map((hit) => hit.itemId)).toEqual([1])
    expect(searcher.hits('cafe saturday')).toEqual([])
  })

  it('needs two letters', () => {
    const { searcher } = setUp([[agent('atlas', 1), [message('user', 'a b c')]]])
    expect(MessageSearch.parse(' a ')).toBeNull()
    expect(MessageSearch.parse('   ')).toBeNull()
    expect(searcher.hits('a')).toEqual([])
    expect(MessageSearch.parse('ab')).not.toBeNull()
  })

  it('searches messages, not tool steps or Hermes’s notes', () => {
    const { model, searcher } = setUp([
      [
        agent('ops', 1),
        [
          message('user', 'Check the backups'),
          { role: 'tool', name: 'terminal', context: 'verify-backups.sh', reactions: [] },
          message('assistant', 'All backups verified.')
        ]
      ]
    ])
    model.thread('ops').state.addNotice('backups compacted')
    expect(searcher.hits('backups').map((hit) => hit.author.kind)).toEqual(['agent', 'you'])
    expect(searcher.hits('verify-backups')).toEqual([])
  })

  it('lists recent chats first and newest messages first, up to the limit', () => {
    const { searcher } = setUp([
      [agent('older', 60), [message('user', 'deploy one'), message('user', 'deploy two')]],
      [agent('newer', 5), [message('assistant', 'deploy three')]]
    ])
    const hits = searcher.hits('deploy')
    expect(hits.map((hit) => hit.contactId)).toEqual(['newer', 'older', 'older'])
    expect(hits.map((hit) => hit.snippet)).toEqual(['deploy three', 'deploy two', 'deploy one'])
    expect(searcher.hits('deploy', 2)).toHaveLength(2)
  })

  it('interleaves dated messages from every chat, newest first, and the undated last', () => {
    const { searcher } = setUp([
      [agent('recent', 1), [message('user', 'deploy at noon', 100), message('user', 'deploy, no time')]],
      [agent('quiet', 60), [message('user', 'deploy at one', 200), message('user', 'deploy at dawn', 50)]]
    ])
    expect(searcher.hits('deploy').map((hit) => hit.snippet)).toEqual(['deploy at one', 'deploy at noon', 'deploy at dawn', 'deploy, no time'])
  })

  it('finds room messages under the member’s sidebar name', () => {
    const { model, searcher } = setUp([[makeContact({ id: 'atlas', name: 'Atlas Research' }), []]])
    const summary = parseRoomSummary({ room_id: 'r1', name: 'Launch', members: [{ member_id: 'm1', profile: 'atlas', handle: 'atlas' }] })!
    const room = model.makeRoomThread(summary)
    room.showDemoRoom([
      { room_id: 'r1', seq: 1, event_id: 'e1', kind: 'message.member', actor: { kind: 'member', id: 'm1' }, payload: { text: 'The launch post is ready', member_id: 'm1' }, created_at: 1_800_000_000 }
    ])
    model.rooms.set('room:r1', room)
    model.contacts = [...model.contacts, contactFromRoom(summary)]
    const hit = searcher.hits('launch post')[0]
    expect(hit.contactId).toBe('room:r1')
    expect(hit.author).toEqual({ kind: 'member', name: 'Atlas Research' })
  })

  it('sees messages that arrive after an earlier search, and forgets ones replaced', () => {
    const { model, searcher } = setUp([[agent('atlas', 1), [message('user', 'hello')]]])
    expect(searcher.hits('invoice')).toEqual([])
    model.thread('atlas').state.sendLocally('Send the invoice')
    expect(searcher.hits('invoice')).toHaveLength(1)
    model.thread('atlas').replaceTranscript([message('user', 'hello again')])
    expect(searcher.hits('invoice')).toEqual([])
  })

  it('leaves out hidden Bots', () => {
    const { model, searcher } = setUp([[agent('atlas', 1), [message('user', 'the invoice')]]])
    model.hiddenBots = model.contacts
    model.contacts = []
    expect(searcher.hits('invoice')).toEqual([])
  })

  it('searches what a reader sees: no Markdown, attachments, quotes or voice files', () => {
    expect(plainMessage('Voice memo saved to: /Users/me/.hermes/cache/audio/tts_20261102_232049_518752.mp3\nAnything else?')).toBe('Anything else?')
    expect(plainMessage('> Atlas: an earlier reply\n\n## Plan\n- **Turbopuffer** for `search`\nMEDIA:/tmp/a.png\n@file:notes.md')).toBe('Plan Turbopuffer for search')
  })

  it('starts the snippet near the first match and marks each word', () => {
    const search = MessageSearch.parse('trial turbopuffer')!
    const snippet = search.snippet('We compared three vector databases over two weeks of real traffic, and Turbopuffer won. Start the trial on Monday.')
    expect(snippet.text.startsWith('…')).toBe(true)
    expect(snippet.text).toContain('Turbopuffer won')
    expect(snippet.matches.map((range) => snippet.text.slice(range.start, range.end).toLowerCase())).toEqual(['turbopuffer', 'trial'])
    expect(search.snippet('Yes, and keep the old search as a trial on Turbopuffer.').text).toBe('Yes, and keep the old search as a trial on Turbopuffer.')
  })

  it('marks matches in the original text when folding changes it', () => {
    const search = MessageSearch.parse('cafe')!
    const snippet = search.snippet('Meet at the Café Noir 🙂')
    expect(snippet.matches.map((range) => snippet.text.slice(range.start, range.end))).toEqual(['Café'])
    expect(fold('ＣＡＦÉ')).toBe('cafe')
  })

  it('finds Turbopuffer in a demo chat and the room', () => {
    const model = makeDemoGateway({ id: 'demo-work', name: 'Work', address: 'https://hermes.example.com', signedIn: true }, Date.now(), new URLSearchParams())
    made.push(model)
    const hits = messageSearcher(model).hits('turbopuffer')
    expect(hits.some((hit) => hit.contactId === 'atlas')).toBe(true)
    expect(hits.some((hit) => hit.contactId.startsWith('room:'))).toBe(true)
  })
})

describe('the gateway’s snippets', () => {
  const marked = (raw: string) => {
    const parsed = parseSnippet(raw)
    return { text: parsed.text, marked: parsed.matches.map((range) => parsed.text.slice(range.start, range.end)) }
  }
  const result = (snippet: string, role: string | null = 'assistant', session = 'c-ledger'): GatewaySearchResult => ({ sessionId: session, lineageRoot: null, role, snippet })

  it('reads FTS marks and cuts', () => {
    expect(marked("...two >>>Hetzner<<< invoices are missing, so I've asked >>>their<<< billing...")).toEqual({
      text: "…two Hetzner invoices are missing, so I've asked their billing…",
      marked: ['Hetzner', 'their']
    })
  })

  it('takes out Markdown and line breaks', () => {
    expect(marked('All but two.\n\n- the **>>>Hetzner<<<** invoices\n  are `missing`')).toEqual({ text: 'All but two. - the Hetzner invoices are missing', marked: ['Hetzner'] })
  })

  it('reads marks spanning words and a mark at the start', () => {
    expect(marked('>>>VAT return<<< filed')).toEqual({ text: 'VAT return filed', marked: ['VAT return'] })
  })

  it('highlights the query in a snippet without marks', () => {
    // Hermes's LIKE fallback cuts the raw text and marks nothing.
    const hit = gatewayHit(result('sk the Hetzner billing team', 'user'), 'ledger', MessageSearch.parse('hetzner')!)!
    expect(hit.matches.map((range) => hit.snippet.slice(range.start, range.end))).toEqual(['Hetzner'])
    expect(hit.author).toEqual({ kind: 'you' })
    expect(hit.itemId).toBeNull()
    expect(hit.date).toBeNull()
  })

  it('starts a snippet near a match far in', () => {
    const hit = gatewayHit(result('All but two. I matched 39 of 41 receipts to the bank statement; the two >>>Hetzner<<< invoices'), 'ledger', MessageSearch.parse('hetzner')!)!
    expect(hit.snippet).toBe('…statement; the two Hetzner invoices')
    expect(hit.matches.map((range) => hit.snippet.slice(range.start, range.end))).toEqual(['Hetzner'])
  })

  it('shows only your words of a message sent while the Bot worked', () => {
    const wrapped = (words: string) => `${steerOpen}\n${words}\n${steerClose}`
    const read = (raw: string) => {
      const { text, matches } = withoutSteerMarker(parseSnippet(raw))
      return [text, ...matches.map((range) => text.slice(range.start, range.end))]
    }
    // Cut anywhere in the wrapping, at either end.
    expect(read('...not a new delivery when replayed from conversation history]\nUse the >>>blue<<< one\n[/OUT-OF-BAND USER...')).toEqual(['Use the blue one', 'blue'])
    expect(read(wrapped('Use the >>>blue<<< one'))).toEqual(['Use the blue one', 'blue'])
    expect(read('[OUT-OF-BAND USER MESSAGE — older wording]\nUse the >>>blue<<< one')).toEqual(['Use the blue one', 'blue'])
    expect(read('...use the >>>blue<<< one...')).toEqual(['…use the blue one…', 'blue'])
    expect(read(`you wrote ${steerClose} and >>>blue<<< after it`)).toEqual([`you wrote ${steerClose} and blue after it`, 'blue'])

    const search = MessageSearch.parse('blue')!
    expect(gatewayHit(result(wrapped('Use the >>>blue<<< one'), 'user'), 'scout', search)!.snippet).toBe('Use the blue one')
    // A reply quoting the wrapping keeps it.
    expect(gatewayHit(result(`It said ${steerOpen} then >>>blue<<< then ${steerClose}`), 'scout', search)!.snippet).toContain(steerClose)
  })

  it('takes only your messages and the Bot’s', () => {
    const search = MessageSearch.parse('deploy')!
    for (const role of ['tool', 'system', null]) expect(gatewayHit(result('>>>deploy<<<', role), 'ops', search)).toBeNull()
    expect(gatewayHit(result('>>>deploy<<<'), 'ops', search)?.author).toEqual({ kind: 'agent' })
  })

  it('leaves out what an artifact’s page sent, which isn’t yours', () => {
    const search = MessageSearch.parse('next')!
    const sent = pagePrompt({ id: 'board', name: 'Launch board' }, `What >>>next<<<, ${'and then '.repeat(20)}?`)
    const words = sent.indexOf('What')
    // Hermes cuts it anywhere, so also in what comes before the words.
    const cuts = [sent, `...${sent.slice(40)}`, `...${sent.slice(sent.indexOf('data, not'), words + 60)}...`, `...${sent.slice(words - 9, words + 60)}...`]
    for (const snippet of cuts) expect(gatewayHit(result(snippet, 'user'), 'atlas', search)).toBeNull()
    for (const yours of ['The >>>next<<< one', '...set <a href="x">the >>>next<<< one</a>']) expect(gatewayHit(result(yours, 'user'), 'atlas', search)?.author).toEqual({ kind: 'you' })
  })

  it('reads Hermes’s page', () => {
    expect(parseSearchPage({ results: [{ session_id: 'c-ledger', lineage_root: 'root', snippet: 'two >>>Hetzner<<<', role: 'assistant', title: 'Bot Chat' }, { snippet: 'no id' }] })).toEqual([
      { sessionId: 'c-ledger', lineageRoot: 'root', role: 'assistant', snippet: 'two >>>Hetzner<<<' }
    ])
  })
})

describe('asking the gateway', () => {
  const ledgerReply = "All but two. I matched 39 of 41 receipts; the two **Hetzner** invoices are missing, so I've asked for copies."
  const result = (snippet: string, session = 'c-ledger'): GatewaySearchResult => ({ sessionId: session, lineageRoot: null, role: 'assistant', snippet })

  /** Atlas's chat is loaded whole; Ledger's holds only its last message, as from the offline copy. */
  function twoChats(http = fakeHTTP({})) {
    const setup = setUp(
      [
        [agent('atlas', 0, { chatId: 'c-atlas' }), [message('assistant', 'Hetzner is cheaper', 1_800_000_000)]],
        [agent('ledger', 60 * 24 * 365, { chatId: 'c-ledger', details: { profile: 'ledger' } }), [message('assistant', 'October invoices drafted', 1_700_000_000)]]
      ],
      http
    )
    setup.model.thread('ledger').hasFullHistory = false
    return setup
  }

  it('asks only for chats not loaded whole, and adds their match after this browser’s own', async () => {
    const { searcher } = twoChats()
    const asked: string[] = []
    searcher.gatewaySearch.fetch = async (profile, query) => {
      asked.push(`${profile}:${query}`)
      return [result('>>>Hetzner<<< from Telegram', 'telegram-chat'), result('...the two >>>Hetzner<<< invoices are missing...')]
    }
    searcher.lookUp('  hetzner ')
    expect(searcher.status('hetzner')).toBe('searching')
    await vi.waitFor(() => expect(searcher.status('hetzner')).toBe('idle'))
    expect(asked).toEqual(['ledger:hetzner'])
    const hits = searcher.hits('hetzner')
    expect(hits.map((hit) => hit.contactId)).toEqual(['atlas', 'ledger'])
    expect(hits[1].itemId).toBeNull()
    expect(hits[1].snippet).toBe('…the two Hetzner invoices are missing…')
  })

  it('doesn’t list a match twice when this browser has it', async () => {
    const { model, searcher } = twoChats()
    model.thread('ledger').replaceTranscript([message('assistant', ledgerReply, 1_600_000_000)])
    searcher.gatewaySearch.fetch = async () => [result("I matched 39 of 41 receipts; the two >>>Hetzner<<< invoices are missing, so I've")]
    searcher.lookUp('hetzner')
    await vi.waitFor(() => expect(searcher.status('hetzner')).toBe('idle'))
    const ledger = searcher.hits('hetzner').filter((hit) => hit.contactId === 'ledger')
    expect(ledger.map((hit) => hit.itemId)).toEqual([0])
  })

  it('opens a match loaded but past the limit in place', async () => {
    const { model, searcher } = twoChats()
    model.thread('ledger').replaceTranscript([message('assistant', ledgerReply, 1_600_000_000)])
    searcher.gatewaySearch.fetch = async () => [result('the two >>>Hetzner<<< invoices are missing')]
    searcher.lookUp('hetzner')
    await vi.waitFor(() => expect(searcher.status('hetzner')).toBe('idle'))
    // Atlas's newer match fills the one place; Ledger's is in this browser all the same.
    const hits = searcher.hits('hetzner', 1)
    expect(hits.map((hit) => hit.contactId)).toEqual(['atlas', 'ledger'])
    expect(hits[1].itemId).toBe(0)
    expect(hits[1].date).toBe(1_600_000_000_000)
  })

  it('cancels a query when a new one comes, and a short one ends the search', async () => {
    const { searcher } = twoChats()
    searcher.gatewaySearch.delayMs = 30_000
    const asked: string[] = []
    searcher.gatewaySearch.fetch = async (_, query) => {
      asked.push(query)
      return [result(`>>>${query}<<< found`)]
    }
    searcher.lookUp('hetz')
    searcher.gatewaySearch.delayMs = 0
    searcher.lookUp('hetzner')
    await vi.waitFor(() => expect(searcher.status('hetzner')).toBe('idle'))
    expect(asked).toEqual(['hetzner'])
    searcher.lookUp('x')
    expect(searcher.gatewaySearch.query).toBeNull()
    expect(searcher.hits('hetzner').every((hit) => hit.itemId !== null)).toBe(true)
  })

  it('drops an answer to an older query', async () => {
    const { searcher } = twoChats()
    let open: () => void = () => undefined
    const gate = new Promise<void>((resolve) => (open = resolve))
    const asked: string[] = []
    searcher.gatewaySearch.fetch = async (_, query) => {
      asked.push(query)
      if (query === 'alpha') await gate
      return [result(`>>>${query}<<< found`)]
    }
    searcher.lookUp('alpha')
    await vi.waitFor(() => expect(asked).toEqual(['alpha']))
    searcher.lookUp('beta')
    open()
    await vi.waitFor(() => expect(searcher.status('beta')).toBe('idle'))
    expect(searcher.gatewaySearch.hits.get('ledger')?.snippet).toBe('beta found')
    expect(searcher.hits('alpha').every((hit) => hit.itemId !== null)).toBe(true)
  })

  it('asks a gateway without the endpoint once', async () => {
    const { searcher } = twoChats()
    let calls = 0
    searcher.gatewaySearch.fetch = async () => {
      calls += 1
      throw new GatewayHTTPFailure(404, 'Session not found (HTTP 404)', { detail: 'Session not found' })
    }
    searcher.lookUp('hetzner')
    await vi.waitFor(() => expect(searcher.gatewaySearch.isUnsupported).toBe(true))
    expect(searcher.status('hetzner')).toBe('idle')
    searcher.lookUp('invoices')
    expect(searcher.status('invoices')).toBe('idle')
    expect(calls).toBe(1)
  })

  it('keeps asking when a profile was removed meanwhile', async () => {
    const { searcher } = twoChats()
    searcher.gatewaySearch.fetch = async () => {
      throw new GatewayHTTPFailure(404, 'x', { detail: "Profile 'ledger' does not exist." })
    }
    searcher.lookUp('hetzner')
    await vi.waitFor(() => expect(searcher.status('hetzner')).toBe('idle'))
    expect(searcher.gatewaySearch.isUnsupported).toBe(false)
  })

  it('searches only this browser while offline, and says so', () => {
    const { link, searcher } = twoChats()
    link.set('offline', 'Can’t reach the gateway.')
    searcher.gatewaySearch.fetch = async () => {
      throw new Error('Asked the gateway while offline')
    }
    searcher.lookUp('hetzner')
    expect(searcher.status('hetzner')).toBe('offline')
    expect(searcher.status('h')).toBe('idle')
    expect(searcher.hits('hetzner').map((hit) => hit.contactId)).toEqual(['atlas'])
  })

  it('calls the search endpoint for the profile and reads Hermes’s answer', async () => {
    const http = fakeHTTP({
      'GET /api/sessions/search?q=hetzner+vat&profile=ledger&limit=100': () => ({
        results: [{ session_id: 'c-ledger', lineage_root: 'c-ledger-root', profile: 'ledger', snippet: 'two >>>Hetzner<<< invoices', role: 'assistant', title: 'Bot Chat' }]
      })
    })
    const { searcher } = twoChats(http)
    searcher.lookUp('hetzner vat')
    await vi.waitFor(() => expect(searcher.status('hetzner vat')).toBe('idle'))
    expect(http.calls).toEqual(['GET /api/sessions/search?q=hetzner+vat&profile=ledger&limit=100'])
    expect(searcher.gatewaySearch.hits.get('ledger')?.snippet).toBe('two Hetzner invoices')
  })

  it('loads the chat, then finds the message', async () => {
    const { model, searcher } = twoChats()
    const hit = gatewayHit(result("I matched 39 of 41 receipts; the two >>>Hetzner<<< invoices are missing, so I've"), 'ledger', MessageSearch.parse('hetzner')!)!
    const thread = model.thread('ledger')
    const location = searcher.locate(hit)
    // The gateway's copy arrives: the older message, then the one this browser had. It's all there is.
    thread.replaceTranscript([message('user', 'Are the receipts in?'), message('assistant', ledgerReply), message('assistant', 'October invoices drafted')])
    thread.hasFullHistory = true
    expect(await location).toEqual({ kind: 'item', itemId: 1 })
  })

  it('says so when the message is gone', async () => {
    const { model, searcher } = twoChats()
    model.thread('ledger').hasFullHistory = true
    model.thread('ledger').hasEarlier = false
    const hit = gatewayHit(result('>>>Hetzner<<< invoices are missing'), 'ledger', MessageSearch.parse('hetzner')!)!
    const location = await searcher.locate(hit)
    expect(location.kind).toBe('unavailable')
    expect(location.kind === 'unavailable' && location.reason).toContain('Ledger')
  })

  it('finds an older Ledger message in the demo and opens it', async () => {
    const model = makeDemoGateway({ id: 'demo-work', name: 'Work', address: 'https://hermes.example.com', signedIn: true }, Date.now(), new URLSearchParams())
    made.push(model)
    const searcher = messageSearcher(model)
    searcher.gatewaySearch.delayMs = 0
    searcher.gatewaySearch.fetch = async (profile, query) => demoSearchResults(profile, query)
    searcher.lookUp('hetzner')
    await vi.waitFor(() => expect(searcher.status('hetzner')).toBe('idle'))
    const hit = searcher.hits('hetzner').find((item) => item.contactId === 'ledger')!
    expect(hit.itemId).toBeNull()
    const location = await searcher.locate(hit)
    expect(location.kind).toBe('item')
    const item = model.thread('ledger').state.all.find((entry) => location.kind === 'item' && entry.id === location.itemId)
    expect(item?.content.kind === 'assistant' && item.content.text).toContain('Hetzner')
  })
})
