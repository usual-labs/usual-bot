/** Where an artifact's cards and its routines' lines go among a chat's rows (src/chat/rows.ts). */
import '../src/phone/globals'
import type { ShownCard } from '@/features/thread/transcriptRows'
import type { Artifact } from '@/model/artifacts/artifact'
import type { Content, TranscriptItem } from '@/model/chat/transcriptItem'
import { type ChatRow, type ChatSaid, chatSaid, sameRow } from '../src/chat/rows'

const items = (...contents: Content[]): TranscriptItem[] => contents.map((content, index) => ({ id: index + 1, rowId: null, date: (index + 1) * 1_000, reactions: [], content }) as TranscriptItem)
const you = (text: string): Content => ({ kind: 'user', text })
const bot = (text: string): Content => ({ kind: 'assistant', text })
const board: Content = { kind: 'artifact', id: 'launch-board', name: 'Launch board', icon: 'board' }
const card: ShownCard = { id: 'launch-board', name: 'Launch board', icon: 'board', isBusy: false }
const unnamed: ShownCard = { id: null, name: 'Artifact', icon: 'page', isBusy: true }
const artifact = (runs: Artifact['runs']) => ({ id: 'launch-board', name: 'Launch board', icon: 'board', runs }) as Artifact

const said = (all: TranscriptItem[], more: Partial<ChatSaid> = {}) => chatSaid({ items: all, load: 0, newLine: null, cardsAt: all.length, failure: null, times: {}, isRunning: false, isForABot: false, ...more })
const kinds = (rows: ChatRow[]) => rows.map((row) => row.kind).filter((kind) => kind !== 'cards')
const messages = (rows: ChatRow[]) => rows.filter((row) => row.kind === 'item')

it('puts a card with the message before it, which it parts from the next', () => {
  const [, first, second] = messages(said(items(you('Make a board.'), bot('Here it is.'), board, bot('It has nine cards.'))))
  expect(first).toMatchObject({ cards: [card], joinsAbove: false, joinsBelow: false })
  expect(second).toMatchObject({ cards: [], joinsAbove: false })
  const [, one, two] = messages(said(items(you('Hello.'), bot('Hi.'), bot('What’s up?'))))
  expect([one, two]).toMatchObject([{ joinsBelow: true }, { joinsAbove: true }])
  // Yours too.
  expect(messages(said(items(you('Nice.'), you('Keep watching it.'))))).toMatchObject([{ joinsBelow: true }, { joinsAbove: true }])
})

it('shows what a turn is making in a row of its own until the turn has said something', () => {
  const asked = items(you('Hello.'), bot('Hi.'), you('Make a board.'))
  const silent = said(asked, { isRunning: true, making: [unnamed], turnStart: 3 })
  expect(kinds(silent)).toEqual(['item', 'item', 'item', 'making'])
  expect(messages(silent).every((row) => row.cards.length === 0)).toBe(true)
  const spoke = said(items(...asked.map(({ content }) => content), bot('One moment.')), { isRunning: true, making: [unnamed], turnStart: 3 })
  expect(kinds(spoke)).toEqual(['item', 'item', 'item', 'item'])
  expect(messages(spoke).at(-1)!.cards).toEqual([unnamed])
})

it('puts a routine’s line after the last message before it', () => {
  const rows = said(items(you('Hello.'), bot('Hi.'), you('Bye.')), { artifacts: [artifact([{ name: 'Morning check', at: 2_500 }])] })
  expect(messages(rows).map(({ runs }) => runs.map(({ routine, name }) => `${routine}: ${name}`))).toEqual([[], ['Morning check: Launch board'], []])
})

it('draws no row again whose cards and lines say the same', () => {
  const all = items(you('Make a board.'), bot('Here it is.'), board)
  const rows = (made: ShownCard[]) => said([...all], { artifacts: [artifact([{ name: 'Morning check', at: 9_000 }])], making: made, turnStart: 0 })
  const [before, after, named] = [rows([{ ...unnamed }]), rows([{ ...unnamed }]), rows([{ ...card, isBusy: true }])]
  expect(before.every((row, index) => sameRow(row, after[index]!))).toBe(true)
  expect(before.map((row, index) => sameRow(row, named[index]!))).toEqual([true, false, true])
})
