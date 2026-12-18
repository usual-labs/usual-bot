/** Port of HermesKitTests/BringOverTests.swift: reading Grok Bot exports for the preview, the messages to the main Bot, and the demo's import. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { demoGateways, makeDemoGateway } from '@/demo'
import { pennyExport, scoutExport } from '@/demo/bringOver'
import { importedProfile, grokBotImportMessage, localImportMessage } from '@/model/bringOver/bringOverSource'
import { bringOverArrival, bringOverGrokBots, bringOverStore, demoBringOver, finishBringOver, pausedRoutines, turnOnRoutines } from '@/model/bringOver/bringingOver'
import { type GrokBot, GrokBotPreview, type GrokBotReading, isSecret, readGrokBotExport } from '@/model/bringOver/grokBotExport'
import { showBot } from '@/model/bots/editing'
import { mainBotState, sendToMainBot } from '@/model/mainBot'

function bots(text: string, file = 'export.json'): GrokBot[] {
  const reading = readGrokBotExport(text, file)
  if (!reading.ok) throw new Error(`Not read: ${reading.problem.kind}`)
  return reading.bots
}

const read = (text: string): GrokBotReading => readGrokBotExport(text, 'export.json')

afterEach(() => vi.useRealTimers())

describe('Grok Bot exports', () => {
  it('counts an export for the preview', () => {
    const [scout] = bots(scoutExport, 'Scout.json')
    expect(scout).toEqual({ name: 'Scout', file: 'Scout.json', notes: 9, skills: 5, routines: 3, eventTriggers: ['Slack'], signIns: [] })
  })

  it('adds up every file', () => {
    const preview = new GrokBotPreview([...bots(scoutExport, 'Scout.json'), ...bots(pennyExport, 'Penny.json')])
    expect(preview.names).toEqual(['Scout', 'Penny'])
    expect(preview.notes).toBe(18)
    expect(preview.skills).toBe(9)
    expect(preview.routines).toBe(6)
    expect(preview.missingLine).toBe('Slack and GitHub triggers')
    expect(preview.leftBehindSummary).toBe('Slack and GitHub triggers, keys')
    expect(preview.leftBehind).toHaveLength(2)
  })

  it('reads a pasted reply with curly quotes and trailing commas', () => {
    const reply = 'Here’s my setup:\n\n```json\n{“format”: “grok-bot-export”, “version”: 1, “bots”: [{“name”: “Kite”, “memories”: [“a”, “b”,],},]}\n```'
    const kite = bots(reply)
    expect(kite.map((bot) => bot.name)).toEqual(['Kite'])
    expect(kite[0].notes).toBe(2)
  })

  it('counts each thing once in a split export', () => {
    const split =
      '```json\n{"format": "grok-bot-export", "bots": [{"name": "Kite", "memories": ["a", "b"]}]}\n```\n' +
      '```json\n{"format": "grok-bot-export", "bots": [{"name": "kite", "memories": ["b", "c"], "skills": [{"name": "s"}]}]}\n```'
    const kite = bots(split)
    expect(kite).toHaveLength(1)
    expect(kite[0].notes).toBe(3)
    expect(kite[0].skills).toBe(1)
  })

  it('refuses an export with keys, as the importer would', () => {
    const exported = '{"format": "grok-bot-export", "bots": [{"name": "Kite", "apps": [{"name": "Mail", "api_key": "x"}]}]}'
    expect(read(exported)).toEqual({ ok: false, problem: { kind: 'credentials', keys: ['bots[0].apps[0].api_key'] } })
    expect(isSecret('SLACK_TOKEN')).toBe(true)
    expect(isSecret('password_hint')).toBe(true)
    expect(isSecret('schedule_cron')).toBe(false)
    expect(isSecret('mcp_url')).toBe(false)
  })

  it('says what’s wrong with other files', () => {
    expect(read('Hello there')).toEqual({ ok: false, problem: { kind: 'notAnExport' } })
    expect(read('{"format": "grok-bot-export", "bots": [{"name": "Kite"')).toEqual({ ok: false, problem: { kind: 'cutOff' } })
    expect(read('{"format": "grok-bot-export", "version": 2, "bots": []}')).toEqual({ ok: false, problem: { kind: 'unsupportedVersion' } })
  })

  it('reads a bare list of Bots, or one Bot, from a file that is only JSON', () => {
    expect(bots('[{"name": "Kite", "skills": [{"name": "s"}]}]').map((bot) => bot.name)).toEqual(['Kite'])
    expect(bots('{"name": "Kite", "instructions": "Fly."}').map((bot) => bot.name)).toEqual(['Kite'])
  })
})

describe('the messages', () => {
  it('names profiles as the importer names them', () => {
    expect(importedProfile('Account Health')).toBe('account-health')
    expect(importedProfile('Default')).toBe('default-bot')
    expect(importedProfile('!!!')).toBe('grok-bot')
  })

  it('names each command and keeps routines paused', () => {
    const message = grokBotImportMessage(bots(scoutExport, 'Scout.json'))
    expect(message).toContain('hermes profile create scout --clone --no-alias')
    // The clone's SOUL.md would turn Scout's role into a memory.
    expect(message).toContain('delete the SOUL.md it copied (only if you just made it)')
    expect(message).toContain('hermes -p scout migrate grok-bot --source <Scout.json> --bot "Scout" --yes')
    expect(message).toContain('don’t pass --activate-routines')
    expect(localImportMessage('openclaw')).toContain('--migrate-secrets')
    expect(localImportMessage('codex')).not.toContain('--migrate-secrets')
    expect(localImportMessage('claude-code')).toContain('hermes migrate claude-code --dry-run')
  })
})

describe('the demo’s Bring Over', () => {
  it('brings Scout and Penny over on Home', async () => {
    vi.useFakeTimers()
    // Work has no main Bot.
    expect(mainBotState(makeDemoGateway(demoGateways[0], Date.now(), new URLSearchParams())).kind).toBe('missing')
    const home = makeDemoGateway(demoGateways[1], Date.now(), new URLSearchParams())
    const files = demoBringOver.files
    const preview = new GrokBotPreview((await Promise.all(files.map(async (file) => readGrokBotExport(await file.data.text(), file.name)))).flatMap((reading) => (reading.ok ? reading.bots : [])))
    const opened = await bringOverGrokBots(home, preview, files)
    expect(opened.id).toBe('default')
    expect(bringOverStore.pending?.bots).toEqual(['Scout', 'Penny'])
    // Not while the main Bot is still at it.
    expect(bringOverArrival(home)).toBeNull()
    await vi.advanceTimersByTimeAsync(15_000)
    const arrival = bringOverArrival(home)
    expect(arrival?.bots.map((bot) => bot.name)).toEqual(['Scout', 'Penny'])
    expect(JSON.stringify(home.existingThread('default')!.state.items)).toContain('migrate grok-bot')
    expect(pausedRoutines(home, arrival!.bots)).toHaveLength(6)
    expect(turnOnRoutines(home, arrival!.bots)).toBe(6)
    expect(pausedRoutines(home, arrival!.bots)).toEqual([])
    finishBringOver(home)
    expect(bringOverArrival(home)).toBeNull()
  })

  it('says a hidden main Bot is in the way, and sends once it’s shown', async () => {
    const home = makeDemoGateway(demoGateways[1], Date.now(), new URLSearchParams())
    const main = home.contacts.find((contact) => contact.id === 'default')!
    home.contacts = home.contacts.filter((contact) => contact.id !== 'default')
    home.hiddenBots = [main]
    expect(mainBotState(home)).toEqual({ kind: 'hidden', bot: main })
    await expect(sendToMainBot(home, 'Hello')).rejects.toThrow('Hermes, your main Bot, is hidden. Show it to bring Bots over.')
    await showBot(home, main)
    expect(mainBotState(home).kind).toBe('ready')
  })

  it('waits for a paused main Bot to resume, while Ask Hermes still reaches it', async () => {
    const home = makeDemoGateway(demoGateways[1], Date.now(), new URLSearchParams())
    const main = home.contacts.find((contact) => contact.id === 'default')!
    main.pausedSince = Date.now()
    expect(mainBotState(home)).toEqual({ kind: 'paused', bot: main })
    await expect(sendToMainBot(home, 'Hello')).rejects.toThrow('Hermes, your main Bot, is paused. Resume it to bring Bots over.')
    expect((await sendToMainBot(home, 'Hello', [], { evenPaused: true })).id).toBe('default')
    main.pausedSince = undefined
    expect(mainBotState(home).kind).toBe('ready')
  })
})
