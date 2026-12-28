// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { local } from '@/lib/storage'
import { ChatKeeps } from '@/model/chat/chatKeeps'
import { Drafts } from '@/model/drafts'
import { draftsFile, moveOver } from '@/model/moveOver'
import { sampleFiles } from '../fixtures/moveOverSample'

afterEach(() => window.localStorage.clear())

describe('moving over from the SwiftUI app', () => {
  it('names a gateway’s file as that app does', async () => {
    // `printf http://100.101.102.103:9119 | shasum -a 256`, its first 12 bytes.
    expect(await draftsFile('http://100.101.102.103:9119')).toMatch(/^[0-9a-f]{24}\.json$/)
  })

  it('brings gateways signed out, with their names, links and what was open', async () => {
    const { gateways, kept, counts, left } = await moveOver(await sampleFiles())
    expect(gateways).toEqual([
      { id: 'made-up-home', name: 'Home', address: 'http://100.101.102.103:9119' },
      { id: 'made-up-cloud', name: 'hermes.example.com', address: 'https://hermes.example.com', cloud: { home: 'made-up-home', machine: 'machine-1', account: 'account-1' } }
    ])
    expect(kept).toMatchObject({
      activeGateway: 'made-up-home',
      'lastChat.made-up-home': 'default',
      'lastChat.made-up-cloud': 'scout',
      'pushToTalkRecipient.made-up-cloud': 'scout',
      'notifies.made-up-cloud': '0',
      appearance: 'dark',
      advancedView: '1',
      commandReturnToSend: '0',
      notificationSound: '0',
      callSpeed: '1.2',
      desktopTalkKey: 'fn'
    })
    // Fn can't be heard by a page, so the page's own key stays off.
    expect(kept.pushToTalkKey).toBeUndefined()
    expect(counts).toEqual({ gateways: 2, drafts: 4, quotes: 6, unsent: 3, pins: 3, snoozes: 0, signIns: 0, settings: 5 })
    expect(left).toEqual([])
  })

  it('leaves drafts, unsent messages and pins that this client reads', async () => {
    const { kept } = await moveOver(await sampleFiles())
    for (const [key, value] of Object.entries(kept)) local.set(key, value)
    const drafts = new Drafts('made-up-home')
    expect(drafts.text('default')).toBe('A draft that isn’t finished yet, number 1')
    expect(drafts.quotes('room:planning')).toHaveLength(2)
    expect(drafts.outbox('default').map(({ id, outbox, files }) => [id, outbox, files?.length ?? 0])).toEqual([
      ['out-1', 'waiting', 0],
      ['out-2', 'failed', 1],
      ['out-3', 'waiting', 0]
    ])
    expect(new Drafts('made-up-cloud').text('default')).toBe('An older draft')
    const [pin] = new ChatKeeps('made-up-home').pins('default')
    expect(new Date(pin!.date!).toISOString()).toBe('2026-06-12T09:30:00.000Z')
  })

  it('brings what Bots may use on the phone, and the phone’s own settings', async () => {
    const files = await sampleFiles()
    const home = 'http://100.101.102.103:9119'
    const access = { default: { readsCalendar: true, addsEvents: false, calendars: ['work'], readsReminders: false, changesReminders: false, contacts: true, location: false } }
    Object.assign(files.defaults, { [`phoneAccess-${home}`]: JSON.stringify(access), builtInTailscale: true, dictationEngine: 'gateway', 'crashReports.keep': false, chatTextSize: 3 })
    const { kept, phones } = await moveOver({ ...files, phones: { [home]: JSON.stringify({ id: 'usual-1', token: 'a'.repeat(64) }) } })
    expect(JSON.parse(kept['phoneAccess.made-up-home']!)).toEqual(access)
    expect(phones).toEqual({ 'made-up-home': { id: 'usual-1', token: 'a'.repeat(64) } })
    expect(kept).toMatchObject({ tailscale: 'on', dictation: 'gateway', 'crash.keep': 'no', chatTextSize: '3' })
  })

  it('says what it can’t bring, and survives files it can’t read', async () => {
    const files = await sampleFiles()
    files.defaults.gateways = JSON.stringify([{ id: 'behind-a-path', address: { baseURL: 'https://hermes.example.com/hermes' } }, { nothing: true }])
    const { gateways, left } = await moveOver(files)
    expect(gateways).toEqual([])
    expect(left).toEqual(['A gateway with a path in its address: this client takes only a host and port', 'A gateway whose entry couldn’t be read'])
    expect((await moveOver({ drafts: {}, defaults: { gateways: 'not json' } })).counts.gateways).toBe(0)
  })
})
