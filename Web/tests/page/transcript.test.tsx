// @vitest-environment jsdom
/** How much of a conversation is built, and what brings the rest (src/features/thread/Transcript.tsx). */
import './browser'
import { act, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ShellProvider, type ShellUI } from '@/features/shell/ShellContext'
import { Transcript } from '@/features/thread/Transcript'
import { transcriptRows } from '@/features/thread/transcriptRows'
import type { TranscriptItem } from '@/model/chat/transcriptItem'

const messages = (count: number): TranscriptItem[] => Array.from({ length: count }, (_, id) => ({ id, content: { kind: 'assistant', text: `Message ${id}.` }, rowId: null, reactions: [], date: null }))

function page(items: TranscriptItem[], over: { newLine?: number | null; target?: number | null; sent?: number; onJumped?: () => void } = {}) {
  return (
    <Transcript
      items={items}
      load={1}
      rows={(start, until) => transcriptRows(items, items.length, start, [], true, new Set(), until)}
      renderRow={(row) => (row.kind === 'item' ? <p data-testid="message">{row.id}</p> : <p>{row.kind}</p>)}
      datedItems={items}
      newLine={over.newLine ?? null}
      target={over.target ?? null}
      onJumped={over.onJumped ?? (() => undefined)}
      arrival={String(items.length)}
      sent={over.sent ?? 0}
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
  await act(async () => earlier()?.click())
  expect(earlier()?.ariaLabel ?? earlier()?.getAttribute('aria-label')).toBe('Loading earlier messages')
  for (let tries = 0; earlier()?.getAttribute('aria-label') === 'Loading earlier messages' && tries < 50; tries++) await act(async () => new Promise((resolve) => setTimeout(resolve, 20)))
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

  it('reaches back to the first new message', async () => {
    await show(page(messages(200), { newLine: 150 }))
    expect(built()[0]).toBeLessThanOrEqual(150)
    expect(document.querySelector('[data-new-line]')?.closest('[data-row-id]')?.getAttribute('data-row-id')).toBe('150')
  })

  it('is the messages around a jump far up, and the newest again once you send', async () => {
    const onJumped = vi.fn()
    await show(page(messages(500), { target: 40, onJumped }))
    await act(async () => new Promise((resolve) => setTimeout(resolve, 40)))
    expect(onJumped).toHaveBeenCalledOnce()
    expect(built()).toContain(40)
    expect(built()).not.toContain(499)
    // Neither the reply being written nor its cards belong here.
    expect(text()).not.toContain('live')
    expect(document.querySelector('[data-row-id="40"]')?.className).toContain('found-row')
    await show(page(messages(501), { sent: 1 }))
    expect(ends()).toEqual([477, 500])
    expect(text()).toContain('live')
  })
})
