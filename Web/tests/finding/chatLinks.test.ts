/** Ports of HermesKit's ChatLinkTests for the page's own links, and of PR #167's count of new messages below. */
import { describe, expect, it } from 'vitest'
import { chatLink } from '@/features/shell/chatLinks'
import { linkedMessage, messageRefItemId, messageRefOf } from '@/features/shell/messageRef'
import { NewBelowCounter, newMessagesText, receivedCount } from '@/features/thread/NewMessagesPill'
import type { Content, TranscriptItem } from '@/model/chat/transcriptItem'

let next = 0
function item(content: Content, extra: Partial<TranscriptItem> = {}): TranscriptItem {
  return { id: next++, content, rowId: null, reactions: [], date: null, ...extra }
}
const origin = 'https://hermes.example.com'

describe('Chat links', () => {
  it('links to a chat, and to a message by its row', () => {
    const said = item({ kind: 'assistant', text: 'Done' }, { rowId: 42, date: 1_700_000_000_000 })
    expect(chatLink('home', 'agent:atlas', null, origin)).toBe(`${origin}/g/home/c/agent%3Aatlas`)
    expect(chatLink('home', 'agent:atlas', said, origin)).toBe(`${origin}/g/home/c/agent%3Aatlas?row=42`)
  })

  it('links to a live message by when it was said, and finds it again near that time', () => {
    const live = item({ kind: 'user', text: 'Ship it' }, { date: 1_700_000_000_250 })
    const link = chatLink('home', 'atlas', live, origin)!
    expect(link).toBe(`${origin}/g/home/c/atlas?at=1700000000.250`)
    const ref = linkedMessage(new URL(link).search)!
    expect(ref).toEqual({ kind: 'time', at: 1_700_000_000_250 })
    // After a reload the gateway's time for it is a little different.
    const reloaded = [item({ kind: 'assistant', text: 'Earlier' }, { rowId: 1, date: 1_699_999_000_000 }), item({ kind: 'user', text: 'Ship it' }, { rowId: 2, date: 1_700_000_030_000 })]
    expect(messageRefItemId(ref, reloaded)).toBe(reloaded[1].id)
    expect(messageRefItemId({ kind: 'time', at: 1_700_000_200_000 }, reloaded)).toBeNull()
  })

  it('names only messages, not tool lines or notices', () => {
    const notice = item({ kind: 'notice', text: 'Model changed' }, { rowId: 3 })
    expect(messageRefOf(notice)).toBeNull()
    expect(chatLink('home', 'atlas', notice, origin)).toBeNull()
  })

  it('reads only a row or a time from the address', () => {
    expect(linkedMessage('?row=7')).toEqual({ kind: 'row', row: 7 })
    expect(linkedMessage('?row=seven')).toBeNull()
    expect(linkedMessage('?at=-4')).toBeNull()
    expect(linkedMessage('?q=hello')).toBeNull()
  })

  it('finds a row among the loaded messages, or says it isn’t loaded', () => {
    const items = [item({ kind: 'user', text: 'a' }, { rowId: 5 }), item({ kind: 'assistant', text: 'b' }, { rowId: 6 })]
    expect(messageRefItemId({ kind: 'row', row: 6 }, items)).toBe(items[1].id)
    expect(messageRefItemId({ kind: 'row', row: 9 }, items)).toBeNull()
  })
})

describe('New messages below', () => {
  const others = (count: number) => Array.from({ length: count }, () => item({ kind: 'assistant', text: 'hi' }))

  it('counts what others send once you scroll up, not your own', () => {
    const items = [...others(2), item({ kind: 'user', text: 'me' })]
    const counter = new NewBelowCounter(receivedCount(items), 1)
    counter.update(receivedCount(items), 1, false)
    expect(counter.count).toBe(0)
    const more = [...items, item({ kind: 'user', text: 'me again' }), ...others(3), item({ kind: 'member', id: 'm', text: 'room' }), item({ kind: 'notice', text: 'note' })]
    counter.update(receivedCount(more), 1, false)
    expect(counter.count).toBe(4)
    expect(newMessagesText(counter.count)).toBe('4 new messages')
  })

  it('starts again at the end, after ×, and in another load', () => {
    const counter = new NewBelowCounter(0, 1)
    counter.update(2, 1, false)
    expect(counter.count).toBe(2)
    counter.dismiss(2)
    expect(counter.count).toBe(0)
    counter.update(3, 1, false)
    expect(counter.count).toBe(1)
    expect(newMessagesText(1)).toBe('1 new message')
    counter.update(3, 1, true)
    expect(counter.count).toBe(0)
    counter.update(40, 2, false)
    expect(counter.count).toBe(0)
  })
})
