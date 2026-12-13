/** Port of HermesKitTests/DemoTests.swift: the demo's two made-up gateways, without a gateway. */
import { describe, expect, it } from 'vitest'
import type { AppInfo } from '@shared/api'
import { createDemoApp, makeDemoGateway } from '@/demo'
import { registerDemo } from '@/demo/registry'
import { alertsOf } from '@/model/notifications/alertRules'
import { pinnedBlockId, unassignedBlockId } from '@/model/sidebar/blocks'

const info: AppInfo = { build: { version: '1.0', build: 0, commit: 'test' }, demo: true, gateways: [], allowedGateways: [] }

function started() {
  const app = createDemoApp(info, new URLSearchParams())
  app.start()
  return app
}

describe('the demo', () => {
  it('shows Bots, a room, sections and a hidden Bot without a gateway', () => {
    const app = started()
    const work = app.active!
    expect(app.showsConnect).toBe(false)
    expect(work.isDemo).toBe(true)
    expect(work.link).toBeNull()
    expect(app.gateways.map((gateway) => gateway.name)).toEqual(['Work', 'Home'])
    expect(work.contacts.map((contact) => contact.id)).toEqual(['forge', 'atlas', 'scribe', 'ops', 'tutor', 'scout', 'ledger', 'room:launch'])
    expect(work.hiddenBots.map((contact) => contact.name)).toEqual(['Courier'])
    const blocks = work.blocks
    expect(blocks.map((block) => block.id)).toEqual([pinnedBlockId, 'demo-product', 'demo-back-office', unassignedBlockId])
    // Tutor is snoozed, in the Snoozed list.
    expect(blocks.map((block) => block.contacts.map((contact) => contact.id))).toEqual([['atlas', 'scribe'], ['forge'], ['ops', 'ledger'], ['room:launch', 'scout']])
    const tutor = work.sidebarContacts.find((contact) => contact.id === 'tutor')!
    expect(tutor.snoozedUntil).toBeGreaterThan(Date.now())
    expect(tutor.pausedSince).toBeLessThan(Date.now())
    expect(alertsOf(work).alerts('atlas').muted).toBe(true)
    expect(alertsOf(work).allows('ledger', true)).toBe(false)
    expect(work.room('room:launch')?.members.map((member) => member.profile)).toEqual(['forge', 'atlas', 'scribe'])
  })

  it('mixes idle, unread, working and needs-you in the list', () => {
    const work = started().active!
    const row = (id: string) => work.sidebarContacts.find((contact) => contact.id === id)!
    expect(['forge', 'scribe', 'ledger'].map((id) => row(id).activity)).toEqual(['needsYou', 'needsYou', 'needsYou'])
    expect(row('ops').activity).toBe('working')
    expect(row('atlas').unreadCount).toBe(1)
    expect(row('ledger').isMarkedUnread).toBe(true)
    expect(row('tutor').activity).toBe('idle')
    expect(row('room:launch').preview).toMatch(/^Forge: The migration ran on staging/)
  })

  it('switches to Home, which shows work going on after a reply', () => {
    const app = started()
    expect([...app.gatewaysWithNews]).toEqual(['demo-home'])
    app.switchTo('demo-home')
    const home = app.active!
    expect([...app.gatewaysWithNews]).toEqual([])
    const row = (id: string) => home.sidebarContacts.find((contact) => contact.id === id)!
    expect(home.sidebarContacts.map((contact) => contact.name)).toEqual(['Hermes', 'Pantry', 'Garden', 'Travel', 'Post', 'Errands', 'Music'])
    expect(row('default')).toMatchObject({ unreadCount: 1, activity: 'working' })
    // Garden's routine runs in a session of its own.
    expect(row('garden').activity).toBe('working')
    app.switchTo('demo-work')
    expect(app.active?.contacts).toHaveLength(8)
  })

  it('never ends: signing out of both brings them back', async () => {
    const app = started()
    await app.signOut('demo-work')
    expect(app.active?.id).toBe('demo-home')
    await app.signOut('demo-home')
    expect(app.gateways.map((gateway) => gateway.id)).toEqual(['demo-work', 'demo-home'])
    expect(app.active?.id).toBe('demo-work')
  })

  it('shows its link down when asked', () => {
    const work = makeDemoGateway({ id: 'demo-work', name: 'Work', address: 'https://hermes.example.com', signedIn: true }, Date.now(), new URLSearchParams('demo-no-network'))
    expect(work.linkState).toMatchObject({ applies: true, isOnline: false, hasNetwork: false, kind: 'offline' })
    const quiet = makeDemoGateway({ id: 'demo-work', name: 'Work', address: 'https://hermes.example.com', signedIn: true }, Date.now(), new URLSearchParams())
    expect(quiet.linkState.applies).toBe(false)
    expect(quiet.botEditingUnavailable).toBeNull()
  })

  it('offers a plugin update when asked', () => {
    const work = makeDemoGateway({ id: 'demo-work', name: 'Work', address: 'https://hermes.example.com', signedIn: true }, Date.now(), new URLSearchParams('demo-plugin-update'))
    expect(work.plugin.needsUpdate).toBe(true)
  })

  it('runs the features’ own demo state on every demo gateway', () => {
    const seen: string[] = []
    registerDemo((model, context) => seen.push(`${model.id}:${context.scene}`))
    const app = started()
    app.switchTo('demo-home')
    expect(seen).toEqual(['demo-work:work', 'demo-home:home'])
  })
})
