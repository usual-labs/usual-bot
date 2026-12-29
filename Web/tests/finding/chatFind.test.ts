/** Find, quotes and pins in one chat. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ChatFinder } from '@/features/thread/chatFinder'
import { isPinOf, pinItemId, pinOf } from '@/model/chat/pinnedMessage'
import type { Content, TranscriptItem } from '@/model/chat/transcriptItem'
import { ChatFindIndex, findPlain, quoteOriginal } from '@/model/search/chatFind'

let next = 0
function item(content: Content, extra: Partial<TranscriptItem> = {}): TranscriptItem {
  return { id: next++, content, rowId: null, reactions: [], date: null, ...extra }
}
const you = (text: string, extra?: Partial<TranscriptItem>) => item({ kind: 'user', text }, extra)
const bot = (text: string, extra?: Partial<TranscriptItem>) => item({ kind: 'assistant', text }, extra)

afterEach(() => vi.useRealTimers())

describe('Find in a chat', () => {
  it('finds messages holding the phrase, newest first, not tool lines or notes', () => {
    const items = [you('Deploy the docs site'), item({ kind: 'notice', text: 'deploy docs' }), bot('I deployed the **docs** site; deploy finished'), bot('Nothing here')]
    const index = new ChatFindIndex()
    expect(index.matches('the docs site', items)).toEqual([items[2].id, items[0].id])
    // Search across chats would find this (every word, any order); Find doesn’t.
    expect(index.matches('docs deploy', items)).toEqual([])
    expect(index.matches('d', items)).toEqual([])
    expect(findPlain(items[1])).toBeNull()
  })

  it('doesn’t find a reply by its quote, which is another message', () => {
    expect(findPlain(you('> Atlas: Postgres is enough\n\nThanks'))).toBe('Thanks')
  })

  it('counts and steps through matches, wrapping round', () => {
    vi.useFakeTimers()
    const items = [you('alpha one'), bot('alpha two'), bot('alpha three')]
    const finder = new ChatFinder()
    finder.items = () => items
    finder.open()
    finder.setQuery('alpha')
    expect(finder.countText).toBe('1 of 3')
    // Return straight after typing shows the newest, not the one after it.
    finder.step(1)
    expect(finder.jump).toBe(items[2].id)
    finder.jumpTaken()
    finder.step(1)
    expect(finder.countText).toBe('2 of 3')
    expect(finder.jump).toBe(items[1].id)
    finder.step(-1)
    finder.step(-1)
    expect(finder.countText).toBe('3 of 3')
    expect(finder.mark(items[0].id)).toBe('current')
    // Marked already; a jump to any other message outlines it.
    expect(finder.outlines(items[0].id)).toBe(false)
    expect(finder.outlines(items[1].id)).toBe(true)
    expect(finder.mark(items[1].id)).toBe('match')
    finder.setQuery('zzz')
    expect(finder.countText).toBe('No matches')
    finder.close()
    expect(finder.mark(items[0].id)).toBeNull()
  })

  it('goes through your own messages from where the last jump went', () => {
    vi.useFakeTimers()
    const items = [you('first'), bot('a'), you('second'), bot('b'), you('third')]
    const finder = new ChatFinder()
    finder.items = () => items
    expect(finder.stepYours(1)).toBe(false)
    expect(finder.notice).toBe('No later message of yours.')
    expect(finder.stepYours(-1)).toBe(true)
    expect(finder.jump).toBe(items[4].id)
    finder.stepYours(-1)
    expect(finder.jump).toBe(items[2].id)
    finder.stepYours(-1)
    expect(finder.jump).toBe(items[0].id)
    expect(finder.stepYours(-1)).toBe(false)
    expect(finder.notice).toBe('No earlier message of yours is loaded here.')
    finder.stepYours(1)
    expect(finder.jump).toBe(items[2].id)
  })
})

describe('quotes', () => {
  it('finds the message a quote came from, before the message quoting it', () => {
    const items = [bot('Postgres **full-text search** is enough until about a million pages.'), you('> Atlas: Postgres full-text search is enough until about…\n\nAnd then?'), bot('Postgres full-text search is enough until about a million pages, again.')]
    const quote = 'Atlas: Postgres full-text search is enough until about…'
    expect(quoteOriginal(quote, items[1].id, items)).toBe(items[0].id)
    expect(quoteOriginal('Atlas: nowhere to be found', items[1].id, items)).toBeNull()
    expect(quoteOriginal('Atlas: ab', items[1].id, items)).toBeNull()
  })

  it('follows a quote and comes back', () => {
    const items = [bot('The plan is ready'), you('> Atlas: The plan is ready\n\nGreat')]
    const finder = new ChatFinder()
    finder.items = () => items
    finder.followQuote('Atlas: The plan is ready', items[1].id)
    expect(finder.jump).toBe(items[0].id)
    expect(finder.backLabel).toBe('Back to your message')
    finder.goBack()
    expect(finder.jump).toBe(items[1].id)
    expect(finder.back).toBeNull()
  })
})

describe('pins', () => {
  it('finds a pin again by its row', () => {
    const pinned = bot('Ship it on Tuesday', { rowId: 42, date: 1_000 })
    const pin = pinOf(pinned, 'Atlas')!
    // A reload numbers the items afresh.
    const reloaded = [bot('Other'), bot('Ship it on Tuesday', { rowId: 42, date: 1_000 })]
    expect(pinItemId(pin, reloaded)).toBe(reloaded[1].id)
  })

  it('finds a live message’s pin by its words within a few minutes', () => {
    const live = bot('Ship it on **Tuesday**', { date: 1_000_000 })
    const pin = pinOf(live, 'Atlas')!
    expect(pin.rowId).toBeNull()
    expect(isPinOf(pin, bot('Ship it on Tuesday', { rowId: 7, date: 1_060_000 }))).toBe(true)
    expect(isPinOf(pin, bot('Ship it on Tuesday', { rowId: 7, date: 1_400_000 }))).toBe(false)
  })

  it('pins messages, not notices, and keeps one line', () => {
    expect(pinOf(item({ kind: 'notice', text: 'Stopped' }), 'Atlas')).toBeNull()
    const pin = pinOf(you('Line one\nline two'), 'You')!
    expect(pin.excerpt).toBe('Line one line two')
    expect(pin.author).toBe('You')
  })
})
