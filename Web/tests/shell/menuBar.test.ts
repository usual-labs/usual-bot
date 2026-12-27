/** What Usual Bot Desktop's menu bar can do in the page (src/features/shell/menuBar.ts). */
import type { DesktopMenuState } from '@shared/desktop'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type MenuEntry, separator } from '@/components/menu'
import { openSheets } from '@/components/sheets'
import { choicesOf, PageMenu } from '@/features/shell/menuBar'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

function menu() {
  const sent: DesktopMenuState[] = []
  const page = new PageMenu((state) => sent.push(state))
  const last = () => {
    vi.runAllTimers()
    return sent[sent.length - 1]
  }
  return { page, sent, last }
}

const entries = (picked: string[]): MenuEntry[] => [
  { kind: 'item', label: 'All Messages', checked: true, onSelect: () => picked.push('all') },
  separator,
  { kind: 'sub', label: 'Mute', entries: [{ kind: 'item', label: '1 Hour', onSelect: () => picked.push('hour') }] },
  { kind: 'item', label: 'Mentions', disabled: true, onSelect: () => picked.push('mentions') },
  { kind: 'note', label: 'On this Mac only' }
]

describe('the menu bar', () => {
  it('has an item on while something in the page listens for it', () => {
    const { page, last } = menu()
    page.setListening('stopReply', true)
    page.setListening('search', true)
    expect(last().on).toEqual(['stopReply', 'search'])
    page.setListening('stopReply', false)
    expect(last().on).toEqual(['search'])
  })

  it('waits behind a sheet, as the page’s own keys do', () => {
    const { page, last } = menu()
    page.setListening('search', true)
    page.setNotifications(() => entries([]))
    const close = openSheets.opened()
    expect(last()).toMatchObject({ on: [], notifications: [] })
    close()
    expect(last()?.on).toEqual(['search'])
  })

  it('says a render’s changes once, and nothing when nothing changed', () => {
    const { page, sent } = menu()
    page.setListening('search', true)
    page.setWords('terminal', { label: 'Hide Terminal' })
    page.setWords('unreadOnly', { ticked: true })
    vi.runAllTimers()
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ labels: { terminal: 'Hide Terminal' }, ticked: ['unreadOnly'] })
    page.setWords('terminal', { label: 'Hide Terminal' })
    vi.runAllTimers()
    expect(sent).toHaveLength(1)
  })

  it('lists the chats ⌘1 to ⌘9 open, nine at most', () => {
    const { page, last } = menu()
    page.setChats(Array.from({ length: 12 }, (_, index) => `Bot ${index}`))
    expect(last().chats).toEqual([])
    page.setListening('goToChat', true)
    expect(last().chats).toHaveLength(9)
  })

  it('runs a notification choice as it is now, by its place', () => {
    const picked: string[] = []
    const { page } = menu()
    page.setNotifications(() => entries(picked))
    expect(choicesOf(entries([]))).toEqual([
      { id: '0', label: 'All Messages', ticked: true },
      {},
      { label: 'Mute', entries: [{ id: '2.0', label: '1 Hour' }] },
      { id: '3', label: 'Mentions', off: true },
      { label: 'On this Mac only' }
    ])
    expect(page.picked('notifications:2.0')).toBe(true)
    page.picked('notifications:0')
    page.picked('notifications:3')
    page.picked('notifications:9')
    expect(picked).toEqual(['hour', 'all'])
  })

  it('gives View’s zoom to the newest open picture or table', () => {
    const { page, last } = menu()
    const zoom = { in: vi.fn(), out: vi.fn(), reset: vi.fn() }
    const giveBack = page.takeZoom(zoom)
    expect(last().zoomsPage).toBe(false)
    page.picked('zoom:in')
    expect(zoom.in).toHaveBeenCalledOnce()
    giveBack()
    expect(last().zoomsPage).toBe(true)
    page.picked('zoom:in')
    expect(zoom.in).toHaveBeenCalledOnce()
  })

  it('leaves a shortcut to the page', () => {
    expect(menu().page.picked('search')).toBe(false)
  })
})
