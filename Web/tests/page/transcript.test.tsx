// @vitest-environment jsdom
/** How much of a conversation is built, and what brings the rest (src/features/thread/Transcript.tsx). */
import { watchFor } from './browser'
import { act, type ReactElement, useRef, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ShellProvider, type ShellUI } from '@/features/shell/ShellContext'
import { ChatFinder, ChatFinderContext } from '@/features/thread/chatFinder'
import { type EarlierMessages, Transcript } from '@/features/thread/Transcript'
import { transcriptRows } from '@/features/thread/transcriptRows'
import type { TranscriptItem } from '@/model/chat/transcriptItem'

const messages = (count: number): TranscriptItem[] => Array.from({ length: count }, (_, id) => ({ id, content: { kind: 'assistant', text: `Message ${id}.` }, rowId: null, reactions: [], date: null }))

function page(items: TranscriptItem[], over: { newLine?: number | null; lineLoads?: number; target?: number | null; sent?: number; waits?: boolean; onJumped?: () => void; earlier?: EarlierMessages } = {}) {
  return (
    <Transcript
      items={items}
      load={1}
      lineLoads={over.lineLoads}
      rows={(start, until) => transcriptRows(items, items.length, start, [], new Set(), until)}
      renderRow={(row) => (row.kind === 'item' ? <p data-testid="message">{row.id}</p> : <p data-waiting-cards={row.kind === 'cards' && over.waits ? '' : undefined}>{row.kind}</p>)}
      datedItems={items}
      newLine={over.newLine ?? null}
      target={over.target ?? null}
      onJumped={over.onJumped ?? (() => undefined)}
      arrival={String(items.length)}
      sent={over.sent ?? 0}
      waits={over.waits}
      earlier={over.earlier}
      header={<p>The beginning</p>}
      label="Chat"
    />
  )
}

// Rows 50 px tall on a 600 px page: jsdom lays nothing out.
Object.defineProperties(HTMLElement.prototype, {
  scrollHeight: { configurable: true, get() { return this.querySelectorAll('[data-row]').length * 50 } },
  clientHeight: { configurable: true, get: () => 600 }
})

let root: Root | null = null
async function show(element: ReactElement) {
  if (!root) {
    document.body.innerHTML = '<div id="root"></div>'
    root = createRoot(document.getElementById('root') as HTMLElement)
  }
  const shown = root
  await act(async () => shown.render(<ShellProvider value={{ isPhone: false } as ShellUI}>{element}</ShellProvider>))
}
afterEach(async () => {
  await act(async () => root?.unmount())
  root = null
})

const text = () => document.body.textContent
const earlier = () => document.querySelector<HTMLButtonElement>('button[aria-label$="earlier messages"]')
async function press() {
  // Its labels as they change: on a busy machine it can be done loading before anyone looks.
  const labels: Array<string | null> = []
  const watcher = new MutationObserver((changes) => labels.push(...changes.map((change) => change.oldValue)))
  watcher.observe(document.body, { subtree: true, attributeFilter: ['aria-label'], attributeOldValue: true })
  await act(async () => earlier()?.click())
  for (let tries = 0; earlier()?.getAttribute('aria-label') === 'Loading earlier messages' && tries < 100; tries++) await act(async () => new Promise((resolve) => setTimeout(resolve, 20)))
  watcher.disconnect()
  expect(labels[0]).toBe('Load earlier messages')
}
const built = () => [...document.querySelectorAll('[data-testid=message]')].map((row) => Number(row.textContent))
const ends = () => [built()[0], built().at(-1)]

describe('what’s built of a conversation', () => {
  it('is its newest page, and earlier messages come a press at a time', async () => {
    await show(page(messages(200)))
    expect(ends()).toEqual([176, 199])
    expect(text()).not.toContain('The beginning')
    await press()
    expect(ends()).toEqual([104, 199])
    await press()
    expect(ends()).toEqual([32, 199])
    await press()
    expect(ends()).toEqual([0, 199])
    expect(text()).toContain('The beginning')
    expect(earlier()).toBeNull()
  })

  it('goes on past what’s loaded, for a chat with older messages', async () => {
    const older = (count: number, before: number) => Array.from({ length: count }, (_, index) => ({ ...messages(1)[0], id: before - count + index }))
    const pages = [older(100, -1000), older(100, -1100)]
    const load = vi.fn()
    /** A chat whose pages take a moment to come, and whose last try fails. */
    function Paged({ fails }: { fails: boolean }) {
      const [{ items, came, failed }, set] = useState({ items: messages(30), came: 0, failed: false })
      // How many came, known before it's drawn, as in the chat: a press just then would get the same page again.
      const got = useRef(0)
      // Whoever asks while one is on its way gets that one, as from the chat.
      const pending = useRef<Promise<TranscriptItem[]> | null>(null)
      const next = () => (pending.current ??= read().finally(() => (pending.current = null)))
      const read = async () => {
        if (!fails && got.current === pages.length) return []
        load()
        await new Promise((resolve) => setTimeout(resolve, 30))
        const added = fails ? [] : pages[got.current++]
        set((now) => ({ items: [...added, ...now.items], came: got.current, failed: fails }))
        return added
      }
      return page(items, { earlier: came < pages.length || fails ? { failed, load: next } : undefined })
    }
    await show(<Paged fails={false} />)
    expect(ends()).toEqual([6, 29])
    await press()
    // All that's loaded shows, and the next page is on its way for the next press.
    expect(ends()).toEqual([0, 29])
    expect(text()).not.toContain('The beginning')
    expect(load).toHaveBeenCalledOnce()
    await press()
    expect(ends()).toEqual([-1072, 29])
    for (let presses = 0; earlier() && presses < 5; presses++) await press()
    expect(ends()).toEqual([-1200, 29])
    expect(load).toHaveBeenCalledTimes(2)
    expect(text()).toContain('The beginning')

    // One that doesn't come leaves what's there, and says so.
    await show(<Paged fails />)
    await press()
    expect(ends()).toEqual([-1200, 29])
    expect(text()).toContain('Couldn’t load them. Try again')
  })

  it('reaches back to the first new message', async () => {
    await show(page(messages(200), { newLine: 150 }))
    expect(built()[0]).toBeLessThanOrEqual(150)
    expect(document.querySelector('[data-new-line]')?.closest('[data-row-id]')?.getAttribute('data-row-id')).toBe('150')
  })

  it('goes to the first new message of what it was missing, unless you’ve gone up', async () => {
    const log = () => document.querySelector<HTMLElement>('[role="log"]')!
    // Nothing has a place in jsdom: the line reads as at the top.
    await show(page(messages(100)))
    const end = log().scrollTop
    expect(end).toBeGreaterThan(0)
    await show(page(messages(102), { newLine: 100, lineLoads: 1 }))
    expect(log().scrollTop).toBeLessThan(end)

    await act(async () => {
      log().scrollTop = 200
      log().dispatchEvent(new Event('scroll'))
    })
    await show(page(messages(104), { newLine: 102, lineLoads: 2 }))
    expect(log().scrollTop).toBe(200)
  })

  it('is the messages around a jump far up, and the newest again once you send', async () => {
    const onJumped = vi.fn()
    const outlined = watchFor(() => document.querySelector('[data-row-id="40"]')?.classList.contains('found-row') === true)
    await show(page(messages(500), { target: 40, onJumped }))
    await act(async () => new Promise((resolve) => setTimeout(resolve, 40)))
    expect(onJumped).toHaveBeenCalledOnce()
    expect(built()).toContain(40)
    expect(built()).not.toContain(499)
    // Neither the reply being written nor its cards belong here.
    expect(text()).not.toContain('live')
    expect(outlined()).toBe(true)
    await show(page(messages(501), { sent: 1 }))
    expect(ends()).toEqual([477, 500])
    expect(text()).toContain('live')
  })

  it('isn’t outlined where Find goes, which marks it itself', async () => {
    const items = messages(30)
    const finder = new ChatFinder()
    finder.items = () => items
    finder.open()
    finder.setQuery('Message 12.')
    finder.step(1)
    const onJumped = vi.fn()
    const outlined = watchFor(() => document.querySelector('.found-row') !== null)
    await show(<ChatFinderContext.Provider value={finder}>{page(items, { target: finder.jump, onJumped })}</ChatFinderContext.Provider>)
    await act(async () => new Promise((resolve) => setTimeout(resolve, 40)))
    expect(onJumped).toHaveBeenCalledOnce()
    expect(outlined()).toBe(false)
    finder.dispose()
  })
})

it('has one button for the way down, which says Needs you only while that’s out of sight', async () => {
  const items = messages(30)
  await show(page(items, { waits: false }))
  const scroller = [...document.querySelectorAll<HTMLElement>('div')].find((element) => element.className.includes('overflow-y-auto'))!
  const scrollTo = (top: number) =>
    act(async () => {
      scroller.scrollTop = top
      scroller.dispatchEvent(new Event('scroll'))
      await new Promise((resolve) => setTimeout(resolve, 30))
    })
  const ways = () => [...document.querySelectorAll('button')].map((button) => button.getAttribute('aria-label') ?? '').filter((label) => /^(Jump to latest|Needs you)/.test(label))
  // jsdom lays nothing out: where the card is on a page 600 px tall.
  let top = 900
  const real = HTMLElement.prototype.getBoundingClientRect
  HTMLElement.prototype.getBoundingClientRect = function () {
    return this === scroller ? new DOMRect(0, 0, 900, 600) : this.matches('[data-row]') && this.textContent === 'cards' ? new DOMRect(0, top, 900, 50) : real.call(this)
  }
  try {
    await scrollTo(400)
    await scrollTo(100)
    expect(ways()).toEqual(['Jump to latest message'])
    await show(page(items, { waits: true }))
    expect(ways()).toEqual(['Needs you. Show what the Bot needs'])
    top = 300
    await scrollTo(90)
    expect(ways()).toEqual(['Jump to latest message'])
  } finally {
    HTMLElement.prototype.getBoundingClientRect = real
  }
})
