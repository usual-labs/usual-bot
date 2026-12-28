// @vitest-environment jsdom
/** Messages older than the ones a chat opened with, on the whole page: the demo's Ledger holds only its last. */
import { act } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { chatKeeps } from '@/model/chat/chatKeeps'
import { pinOf } from '@/model/chat/pinnedMessage'
import { watchFor } from './browser'
import { openPage } from './openPage'

const soon = (check: () => void) => act(async () => vi.waitFor(check, { timeout: 5_000 }))

async function openLedger() {
  const page = await openPage('/g/{gateway}/c/ledger')
  const gateway = page.app.active!
  const thread = gateway.thread('ledger')
  return { page, gateway, thread, older: thread.demoEarlier! }
}

describe('a chat with older messages on the gateway', () => {
  it('brings them above what’s there, neither new nor sent', async () => {
    const { page, thread, older } = await openLedger()
    expect(page.text()).not.toContain(older[0].text)
    const loading = watchFor(() => page.has('Loading earlier messages'))
    await page.press('Load earlier messages')
    await soon(() => expect(page.text()).toContain(older[0].text))
    expect(loading()).toBe(true)
    expect(page.has(/earlier messages/)).toBe(false)
    expect(page.text()).not.toMatch(/\d new message/)
    expect(thread.unreadCount).toBe(0)
  })

  it('gets to a pinned one', async () => {
    const { page, gateway, thread, older } = await openLedger()
    const pinned = older.find((message) => message.role === 'assistant')!
    const pin = pinOf({ id: 0, content: { kind: 'assistant', text: pinned.text! }, rowId: null, reactions: [], date: pinned.timestamp! * 1000 }, 'Ledger')!
    await act(async () => chatKeeps(gateway).setPins('ledger', [pin]))
    const outlined = watchFor(() => {
      const found = thread.state.earlier.find((item) => item.content.kind === 'assistant')
      return found !== undefined && document.querySelector('.found-row')?.getAttribute('data-row-id') === String(found.id)
    })
    await page.press(/^Pinned/)
    await soon(() => expect(outlined()).toBe(true))
  })
})
