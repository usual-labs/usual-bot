/** What both apps say of an artifact around a chat (src/model/artifacts/shown.ts, words.ts). */
import { describe, expect, it } from 'vitest'
import { type Artifact, parseArtifact } from '@/model/artifacts/artifact'
import { isArtifactWake, isArtifactWakePreview } from '@/model/artifacts/artifactWake'
import type { BotArtifacts } from '@/model/artifacts/BotArtifacts'
import { cardOf, roomArtifacts, runLines, siteSwitches, wakeSwitch } from '@/model/artifacts/shown'
import { barWords, fixRequest, tileWords, when } from '@/model/artifacts/words'
import type { Content, TranscriptItem } from '@/model/chat/transcriptItem'

const minute = 60_000
const now = new Date(2026, 11, 30, 12, 0).getTime()
const board = (changes: Partial<Artifact> = {}): Artifact => ({
  ...parseArtifact({ id: 'launch-board', name: 'Launch board', icon: 'board', made_at: 1, updated_at: 1, page_revision: 1, data_revision: 'd1', sites: [], runs: [] })!,
  madeAt: now - 26 * 60 * minute,
  updatedAt: now - 26 * 60 * minute,
  ...changes
})
/** A Bot with these, as far as a card asks. */
const bot = (list: Artifact[], more: Partial<BotArtifacts> = {}) =>
  ({ phase: 'ready', readAt: now, canWake: true, deleted: new Map(), get: (id: string) => list.find((each) => each.id === id) ?? null, brokenBy: () => null, isAskedToFix: () => false, ...more }) as unknown as BotArtifacts
const place = { date: now - minute, owner: 'Fable' }

describe('a card', () => {
  const made = { id: 'launch-board', name: 'Board', icon: 'list' } as const
  const words = (state: ReturnType<typeof cardOf>) => (state?.kind === 'shown' ? [state.name, state.detail, state.mark] : (state?.words ?? null))

  it('is called what the artifact is called today, and says when it changed', () => {
    expect(words(cardOf(bot([board()]), made, place, now))).toEqual(['Launch board', 'Artifact · made yesterday', 'opens'])
    expect(words(cardOf(bot([]), made, { ...place, date: now + minute }, now))).toEqual(['Board', 'Artifact', 'opens'])
  })

  it('says it’s being written, stopped working, or was deleted', () => {
    expect(words(cardOf(bot([]), made, { ...place, isBusy: true }))).toEqual(['Board', 'Fable is making it', 'busy'])
    expect(words(cardOf(bot([board()]), made, { ...place, isBusy: true }))).toEqual(['Launch board', 'Fable is changing it', 'busy'])
    const broken = { brokenBy: () => ({ message: 'x', line: 1, isBlank: true }) }
    expect(words(cardOf(bot([board()], broken), made, place))).toEqual(['Launch board', 'Stopped working', 'broken'])
    expect(words(cardOf(bot([board()], { ...broken, isAskedToFix: () => true }), made, place))).toEqual(['Launch board', 'You asked Fable to fix it', 'opens'])
    expect(words(cardOf(bot([], { deleted: new Map([['launch-board', 'Launch board']]) }), made, place))).toBe('Launch board was deleted')
  })

  it('isn’t there for one the Bot never made', () => {
    expect(cardOf(bot([]), { id: 'made-up' }, place)).toBeNull()
    // The list may be from before it.
    expect(cardOf(bot([], { readAt: now - 2 * minute }), { id: 'made-up' }, place)).not.toBeNull()
    expect(cardOf(bot([], { phase: 'failed' }), { id: 'made-up' }, place)).not.toBeNull()
  })

  it('says whose it is in a room', () => {
    expect(words(cardOf(bot([board()]), made, { ...place, isRoom: true }, now))).toEqual(['Launch board', 'Fable’s artifact', 'opens'])
  })
})

describe('what its menu switches', () => {
  it('offers Wake with Labs on, and wherever it’s on to turn off', () => {
    expect([wakeSwitch(bot([]), board(), 'Fable', false), wakeSwitch(bot([], { canWake: false }), board(), 'Fable', true)]).toEqual([null, null])
    expect(wakeSwitch(bot([]), board(), 'Fable', true)).toMatchObject({ isOn: false, choice: { wake: true } })
    expect(wakeSwitch(bot([]), board({ wakesBot: true }), 'Fable', false)).toMatchObject({ isOn: true, choice: { wake: false } })
  })

  it('takes back a site you answered about, and not one still asked for', () => {
    const sites: Artifact['sites'] = [
      { host: 'a.example.com', why: '', state: 'allowed' },
      { host: 'b.example.com', why: '', state: 'refused' },
      { host: 'c.example.com', why: '', state: 'asked' }
    ]
    expect(siteSwitches(board({ sites })).map(({ label, isOn, choice }) => [label, isOn, choice])).toEqual([
      ['a.example.com', true, { site: { host: 'a.example.com', allowed: false } }],
      ['b.example.com', false, { site: { host: 'b.example.com', allowed: true } }]
    ])
  })
})

const item = (id: number, date: number | null, content: Content): TranscriptItem => ({ id, content, rowId: null, reactions: [], date })

it('a room’s are what its members showed, the newest first and each once', () => {
  const says = (id: number, member: string, text: string) => item(id, now, { kind: 'member', id: member, text } as Content)
  const show = (id: string) => `::artifact{id="${id}"}`
  const items = [says(1, 'm1', show('board')), says(2, 'm2', `Mine:\n${show('board')}\n${show('list')}`), says(3, 'gone', show('chart')), says(4, 'm1', show('board')), item(5, now, { kind: 'user', text: show('list') })]
  expect(roomArtifacts(items, (member) => ({ m1: 'forge', m2: 'atlas' })[member] ?? null)).toEqual([
    { profile: 'forge', id: 'board' },
    { profile: 'atlas', id: 'board' },
    { profile: 'atlas', id: 'list' }
  ])
})

describe('the lines a routine’s updates leave', () => {
  const at = (minutes: number) => now + minutes * minute
  const items = [item(1, at(0), { kind: 'user', text: 'Hi' }), item(2, at(1), { kind: 'activity', steps: [] } as unknown as Content), item(3, at(2), { kind: 'assistant', text: 'Hello' }), item(4, at(60), { kind: 'user', text: 'Back' })]
  const shown = ({ content }: TranscriptItem) => content.kind !== 'activity'
  const lines = (artifacts: Artifact[], from = items) => [...runLines(from, artifacts, shown)].map(([index, list]) => [index, list.map(({ routine, name, at: time }) => `${routine} · ${name} · ${(time - now) / minute}`)])

  it('are where they happened, one for each artifact between two messages', () => {
    const runs = [5, 10, 61].map((minutes) => ({ at: at(minutes), name: 'Morning check' }))
    expect(lines([board({ runs }), board({ id: 'signups', name: 'Signups', runs: [{ at: at(7), name: 'Counter' }] })])).toEqual([
      [2, ['Counter · Signups · 7', 'Morning check · Launch board · 10']],
      [3, ['Morning check · Launch board · 61']]
    ])
  })

  it('leave out one from before the chat, and one whose routine posted there', () => {
    expect(lines([board({ runs: [{ at: at(-5), name: 'Morning check' }] })])).toEqual([])
    const posted = [...items, item(5, at(71), { kind: 'routine', name: 'Morning check', text: 'All done.' } as unknown as Content)]
    expect(lines([board({ runs: [{ at: at(70), name: 'Morning check' }] })], posted)).toEqual([])
  })
})

describe('the words', () => {
  it('say when, as short as it can be said', () => {
    const said = [0.5, 5, 60 * 3, 60 * 26, 60 * 24 * 3, 60 * 24 * 20, 60 * 24 * 400].map((minutes) => when(now - minutes * minute, now, 'en-GB'))
    expect(said).toEqual(['just now', '5 minutes ago', '9:00', 'yesterday', 'Sunday', '10 Dec', '25 Nov 2025'])
  })

  it('name the routine that updated it, and whose it is in a room', () => {
    const updated = board({ updatedAt: now - 3 * 60 * minute, by: { who: 'routine', name: 'Morning check' } })
    expect([barWords(board(), null, now, 'en-GB'), barWords(updated, null, now, 'en-GB'), barWords(updated, 'Forge', now, 'en-GB')]).toEqual(['Made yesterday', 'Updated 9:00 by Morning check', 'Forge’s · updated 9:00 by Morning check'])
    expect([tileWords(updated, null, now, 'en-GB'), tileWords({ ...updated, isPinned: true }, null, now, 'en-GB'), tileWords(updated, 'Forge', now, 'en-GB')]).toEqual(['Updated 9:00', 'Pinned · updated 9:00', 'Forge’s · updated 9:00'])
  })

  it('tell the Bot what went wrong, and that the data stays', () => {
    expect(fixRequest(board(), { message: 'x is not\n defined', line: 3 })).toBe('Your artifact “Launch board” (launch-board) stopped working: x is not defined (line 3). Fix its page and keep its data.')
    expect(fixRequest(board(), null)).toBe('Your artifact “Launch board” (launch-board) stopped working. Fix its page and keep its data.')
  })
})

it('knows the message that wakes a Bot from one that mentions it', () => {
  const wake = '<usual-bot-artifact-changes id="launch-board" name="Launch board">\n1 change\n</usual-bot-artifact-changes>'
  expect([isArtifactWake(wake), isArtifactWake(`What is ${wake}`), isArtifactWakePreview(wake.slice(0, 40))]).toEqual([true, false, true])
})
