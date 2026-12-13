/**
 * Port of WaitingOnYouTests.swift's rows and ChatOrderTests.swift's neighbour, on the demo's Work
 * gateway: what waits on you, who asks, and the chat that opens once the open one is gone.
 */
import { describe, expect, it } from 'vitest'
import type { AppInfo } from '@shared/api'
import { createDemoApp } from '@/demo'
import { neighbour } from '@/features/sidebar/chatOrder'
import { rowSpeech } from '@/features/sidebar/speech'
import { makeContact } from '@/model/contact'
import { sidebarWaitingRows, waitingCount, waitingLead } from '@/model/sidebar/waiting'

const info: AppInfo = { build: { version: '1.0', build: 0, commit: 'test' }, demo: true, gateways: [], allowedGateways: [] }

function work() {
  const app = createDemoApp(info, new URLSearchParams())
  app.start()
  return app.active!
}

describe('waiting on you', () => {
  it('lists each request by who asks, in sidebar order', () => {
    const rows = sidebarWaitingRows(work(), false)
    expect(rows.map((row) => `${row.title} (${row.action.kind})`)).toEqual([
      'Scribe has a question (open)',
      'Scribe wants to connect Notion and Google Drive (open)',
      'Forge wants to run a command (approve)',
      'Forge wants to read and change a folder (approve)',
      'Forge in Launch crew wants to run a command (approve)',
      'Ledger needs your sudo password (open)',
      'Ledger needs a secret (open)',
      'Ledger needs you for a sign-in (open)',
      'Ledger needs you for a sign-in (open)',
      'Ledger needs you for a sign-in (open)'
    ])
    const forge = rows.find((row) => row.contact.id === 'forge')!
    expect(forge.action.kind === 'approve' && forge.action.choices).toEqual(['once', 'session', 'always', 'deny'])
  })

  it('lists a Bot that needs you at its computer, with its own words', () => {
    const model = work()
    const atlas = model.thread('atlas')
    atlas.setComputerReady(true)
    // As its newest reply would read (`computerAskIn`), set after the update that reads it.
    atlas.sidebar = { ...atlas.sidebar, computerAsk: { id: 'sign-in', why: 'Please sign in to the bank, then tell me.' } }
    model.sidebarChanged()
    const row = sidebarWaitingRows(model, false).find((item) => item.id === 'sign-in')
    expect(row).toMatchObject({ title: 'Atlas needs you at its computer', detail: 'Please sign in to the bank, then tell me.', action: { kind: 'open' } })
  })

  it('shows the command only in the Advanced view', () => {
    const forge = (advanced: boolean) => sidebarWaitingRows(work(), advanced).find((row) => row.contact.id === 'forge')!
    expect(forge(true).detail).toContain('psql')
    expect(forge(false).detail ?? '').not.toContain('psql')
  })

  it('counts what notifies, and leads the title with one name or a count', () => {
    const model = work()
    const total = waitingCount(model)
    expect(total).toBe(sidebarWaitingRows(model, false).length)
    // Its command and the folder behind it.
    expect(waitingCount(model, (id) => id === 'forge')).toBe(2)
    expect(waitingLead(model, (id) => id === 'forge')).toBe('2 waiting on you')
    expect(waitingLead(model, (id) => id === 'scribe')).toBe('2 waiting on you')
    expect(waitingLead(model, (id) => id.startsWith('room:'))).toBe('Launch crew needs you')
    expect(waitingLead(model)).toBe(`${total} waiting on you`)
    expect(waitingLead(model, () => false)).toBeNull()
  })
})

describe('leaving the open chat', () => {
  it('opens the one below, or the one above when it was last', () => {
    expect(neighbour('b', ['a', 'b', 'c'])).toBe('c')
    expect(neighbour('c', ['a', 'b', 'c'])).toBe('b')
    expect(neighbour('a', ['a'])).toBeNull()
    expect(neighbour('gone', ['a', 'b'])).toBeNull()
  })
})

describe('a row in words', () => {
  it('says what the Bot is for after its name, and its notifications last', () => {
    const scribe = makeContact({ id: 'scribe', name: 'Scribe', details: { profile: 'scribe', description: 'Writes the blog posts. Also edits.' } })
    expect(rowSpeech(scribe, 'Done', null, 'Muted')).toMatch(/^Scribe, Writes the blog posts, .*Done, Muted$/)
  })
})
