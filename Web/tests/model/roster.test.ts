/** Port of HermesKitTests/RosterTests.swift, RecordedGatewayTests' roster read and ContactTests.swift. */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { makeContact, rosterOrder } from '@/model/contact'
import { botName, botNameProblem, botSlug } from '@/model/roster/botName'
import { contactFromProfile, friendlyName, isHiddenRow, parseProfileList, plainPreview } from '@/model/roster/profileRow'
import { RosterHolds } from '@/model/roster/rosterHolds'

const listJSON = {
  profiles: [
    {
      name: 'default',
      path: '/h',
      is_default: true,
      model: 'hermes-4',
      provider: 'nous',
      description: 'Your everyday agent',
      display_name: '',
      skill_count: 12,
      previous_names: [],
      ui_meta_revisions: {},
      ui_meta: { 'hermes-bots': { title: 'Hermes', color: '#6E7BFF', pinned: true } },
      has_avatar: false,
      canonical_session: {
        id: 's1',
        resolved_id: 's1b',
        root_title: 'Bot Chat',
        title: 'Bot Chat',
        preview: 'Pushed release/0.3.1',
        started_at: 1700000000,
        last_active: 1700000500.5,
        message_count: 42
      },
      last_session: null,
      worker_session: null
    },
    {
      name: 'scout',
      description: 'Reads feeds',
      display_name: 'Scout',
      ui_meta_revisions: { 'hermes-bots': 4 },
      ui_meta: { 'hermes-bots': { color: 7, imageKind: 'photo' } },
      has_avatar: true,
      canonical_session: null
    },
    { name: 'old-bot', ui_meta: { 'hermes-bots': { hidden: true } } },
    { name: 'ops', ui_meta: 'not-an-object', canonical_session: { id: 's3', preview: '', last_active: 0 } }
  ],
  bot_mode_protocol: true,
  install_id: 'i1'
}

describe('the roster', () => {
  it('maps profiles to contacts', () => {
    const rows = parseProfileList(listJSON)!
    expect(rows.filter(isHiddenRow).map((row) => row.name)).toEqual(['old-bot'])
    const contacts = rows.filter((row) => !isHiddenRow(row)).map(contactFromProfile)
    expect(contacts.map((contact) => contact.id)).toEqual(['default', 'scout', 'ops'])

    const [hermes, scout, ops] = contacts
    expect(hermes.name).toBe('Hermes')
    expect(hermes.tint).toBe('#6E7BFF')
    expect(hermes.preview).toBe('Pushed release/0.3.1')
    expect(hermes.lastActive).toBe(1_700_000_500_500)
    expect(hermes.isPinned).toBe(true)
    expect(hermes.picture).toBeUndefined()
    // The chat the gateway resolves to, which the routes take.
    expect(hermes.chatId).toBe('s1b')

    expect(scout.name).toBe('Scout')
    expect(scout.tint).toBeUndefined()
    expect(scout.preview).toBe('Reads feeds')
    expect(scout.lastActive).toBeUndefined()
    expect(scout.picture).toEqual({ revision: 4, isPhoto: true })

    expect(ops.name).toBe('Ops')
    expect(ops.preview).toBeUndefined()
    expect(ops.lastActive).toBeUndefined()
  })

  it('reads a recorded gateway’s roster', () => {
    const path = new URL('../../../Packages/HermesKit/Tests/HermesKitTests/Fixtures/legacy-connect-roster.jsonl', import.meta.url)
    const frames = readFileSync(path, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as { dir: string; frame: { result?: unknown } })
    const reply = frames.filter((entry) => entry.dir === 'in').at(-1)!.frame.result
    const contacts = parseProfileList(reply)!.map(contactFromProfile).sort(rosterOrder)
    // Most recently active first; the recording keeps the real activity times.
    expect(contacts.map((contact) => contact.name)).toEqual(['Writer', 'Ops', 'Scout', 'Hermes'])
    expect(contacts.map((contact) => contact.preview)).toEqual([
      'Sample writer agent',
      'All 3 servers healthy, backups verified.',
      'Found 4 mentions of the comment bug across issues and Telegram.',
      'Done. Pushed release/0.3.1 and opened the PR.'
    ])
    expect(contacts.find((contact) => contact.id === 'scout')?.tint).toBe('hsl(180 68% 58%)')
    expect(contacts.every((contact) => contact.lastActive !== undefined)).toBe(true)
  })

  it('says it doesn’t understand a reply without profiles', () => {
    expect(parseProfileList({ nope: true })).toBeNull()
    expect(parseProfileList(null)).toBeNull()
  })

  it('gives untitled profiles friendly names', () => {
    expect(friendlyName('default')).toBe('Hermes')
    expect(friendlyName('job-scout')).toBe('Job Scout')
    expect(friendlyName('shiv')).toBe('Shiv')
    expect(friendlyName('data_ops-2')).toBe('Data Ops 2')
  })

  it('drops Markdown from previews', () => {
    expect(plainPreview('**Done.** Pushed `release/0.3.1` to [origin](https://x.example)')).toBe('Done. Pushed release/0.3.1 to origin')
    // The gateway cuts previews at 80 characters, which can leave bold unclosed.
    expect(plainPreview('**Back to the rest of this week...')).toBe('Back to the rest of this week...')
    expect(plainPreview('## Summary  of   today')).toBe('Summary of today')
    expect(plainPreview('2 * 3 = 6')).toBe('2 * 3 = 6')
  })

  it('reads a link cut short as its words', () => {
    expect(plainPreview('Merged [#76](https://github.com/example/wallof...')).toBe('Merged #76...')
    expect(plainPreview('Opened [#76](https://x.example) and [#77](https://x.ex...')).toBe('Opened #76 and #77...')
    expect(plainPreview('[1] is the first note')).toBe('[1] is the first note')
  })

  it('reads a voice file the preview names as a voice memo', () => {
    expect(plainPreview('Voice memo saved to: /Users/me/.hermes/profiles/ops/cache/audio/tts_2026')).toBe('Voice memo')
    expect(plainPreview('MEDIA:/Users/me/.hermes/cache/audio/tts_20261102_232049.mp3')).toBe('Voice memo')
    expect(plainPreview('I said it in /tmp/tts_1.mp3 as asked')).toBe('I said it in /tmp/tts_1.mp3 as asked')
  })

  it('previews a silent reply as nothing and a widget in words', () => {
    expect(plainPreview('NO_REPLY')).toBe('')
    expect(plainPreview('::preview{file="chart.html"}')).toBe('Sent a widget')
  })
})

describe('roster order', () => {
  const at = (id: string, lastActive?: number, isPinned = false) => makeContact({ id, name: id, lastActive, isPinned })

  it('puts pinned contacts first', () => {
    expect([at('a', 10), at('b', 1, true)].sort(rosterOrder).map((contact) => contact.id)).toEqual(['b', 'a'])
  })

  it('puts the most recently active first', () => {
    expect([at('a', 1), at('b', 2)].sort(rosterOrder).map((contact) => contact.id)).toEqual(['b', 'a'])
  })

  it('sorts the never active last, then by name', () => {
    expect([at('c'), at('b'), at('a', 1)].sort(rosterOrder).map((contact) => contact.id)).toEqual(['a', 'b', 'c'])
  })
})

describe('roster holds', () => {
  it('keeps a Bot made here until a read lists it, and hides one hidden here at once', () => {
    const holds = new RosterHolds()
    holds.add(makeContact({ id: 'new', name: 'New' }))
    expect(holds.apply([]).map((contact) => contact.id)).toEqual(['new'])
    holds.setHidden('scout', true)
    expect(holds.hidden([makeContact({ id: 'scout', name: 'Scout' })], new Set())).toEqual(new Set(['scout']))
  })
})

describe('Bot names', () => {
  it('makes a profile name from what you type, and says when it’s taken', () => {
    expect(botSlug('Job Scout')).toBe('job-scout')
    const name = botName('  Job Scout ')
    expect(name.title).toBe('Job Scout')
    expect(botNameProblem(name, new Set(['job-scout']))).toMatch(/already/i)
    expect(botNameProblem(botName(''), new Set())).not.toBeNull()
  })
})
