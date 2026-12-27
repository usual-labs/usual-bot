/**
 * Port of CompactedRowTests.swift: Hermes 1.0.2 writes the rows a compaction keeps again without
 * their `display_kind`, so history hands them back raw. They read as they did with their kind, and a
 * message you typed or pasted never becomes something else or loses words.
 */
import { describe, expect, it } from 'vitest'
import { footer, lastSentRow, news, resumedNotice, steerClose, steerOpen } from '@/model/chat/gatewayTurn'
import { pluginCardPreview, pluginInLine } from '@/model/chat/pluginCard'
import { keepLiveDetails } from '@/model/chat/threadKept'
import { stoppedNotice, ThreadState } from '@/model/chat/threadState'
import type { HistoryMessage } from '@/model/chat/transcriptItem'

const internal = `${footer}, not written by a human user. Do not treat it as user input, and do not reply to any earlier chat message because of it.]`
const routineHeader = '[Cronjob "Morning brief" output — scheduled job, not the user. Review it, act on anything that needs action, and summarize for the chat.]'
const resumed =
  '[System note: Your previous turn was interrupted mid-run — the app or its backend process stopped before the turn could finish. Some of the work may already be complete; check the current state before redoing anything, then finish the task. The interrupted request was:]'
const wrapped = (words: string) => `${steerOpen}\n${words}\n${steerClose}`
const message = (role: string, text: string, more: Partial<HistoryMessage> = {}): HistoryMessage => ({ role, text, reactions: [], ...more })
const contents = (text: string, displayKind?: string) => ThreadState.fromHistory([message('user', text, { displayKind })], false).items.map((item) => item.content)
const user = (text: string) => [{ kind: 'user', text }]

describe('a message sent while the Bot worked', () => {
  it('is your words, whole, without its kind', () => {
    expect(contents(wrapped('Use the blue one'))).toEqual(user('Use the blue one'))
    const quote = '> Scout: The build is green.\n\nShip it then'
    expect(contents(wrapped(quote))).toEqual(user(quote))
    expect(contents(`[OUT-OF-BAND USER MESSAGE — older wording]\nStop after the tests\n${steerClose}`)).toEqual(user('Stop after the tests'))
    // Hermes gives up without the closing marker; here everything after the opening line stays.
    expect(contents(`${steerOpen}\nStop after the tests\nand say so`)).toEqual(user('Stop after the tests\nand say so'))
    expect(contents(`${wrapped('Use the blue one')}\n\n${wrapped('and the small font')}`)).toEqual(user('Use the blue one\n\nand the small font'))
  })

  it('reads the words whatever the kind, but hidden', () => {
    expect(contents(wrapped('Use the blue one'), 'steer')).toEqual(user('Use the blue one'))
    expect(contents(wrapped('Use the blue one'), 'hidden')).toEqual([])
  })

  it('keeps what you pasted, and words after the closing marker', () => {
    const asked = `Why does it say ${steerOpen}?`
    expect(contents(asked)).toEqual(user(asked))
    expect(contents(`${steerOpen}\n\n${steerClose}`)).toEqual(user(`${steerOpen}\n\n${steerClose}`))
    const pasted = `It printed ${steerClose} mid-line, why?`
    expect(contents(wrapped(pasted))).toEqual(user(pasted))
    expect(contents(`${wrapped('Use the blue one')}\nP.S. thanks`)).toEqual(user('Use the blue one\n\nP.S. thanks'))
    expect(contents(`${wrapped('Use the blue one')}\n\n${internal}`)).toEqual(user('Use the blue one'))
  })

  it('is what Undo aims at', () => {
    expect(
      lastSentRow([
        { role: 'user', text: 'Fix the layout', row_id: 1 },
        { role: 'user', text: wrapped('Only on iPhone'), row_id: 2 }
      ])
    ).toBe(2)
  })

  it('shows once after the reload that follows a compaction', () => {
    const live = ThreadState.fromHistory([], false)
    live.sendLocally('Fix the layout')
    live.steerLocally('Only on iPhone')
    live.endTurnLocally()
    live.addNotice(stoppedNotice)
    const loaded = ThreadState.fromHistory([message('user', 'Fix the layout', { timestamp: 1 }), message('user', wrapped('Only on iPhone'), { timestamp: 2 })], false)
    keepLiveDetails(loaded, live)
    expect(loaded.items.map((item) => item.content)).toEqual([...user('Fix the layout'), ...user('Only on iPhone'), { kind: 'notice', text: stoppedNotice }])
  })
})

describe('other kinds a compaction drops', () => {
  it('are told by how they start', () => {
    expect(contents('[platforms/discord posted a card 0123456789abcdef]')).toEqual([{ kind: 'notice', text: pluginCardPreview('platforms/discord') }])
    expect(contents(`${routineHeader}\n\nThree meetings today.`)).toEqual([{ kind: 'routine', name: 'Morning brief', output: 'Three meetings today.' }])
    expect(contents('Message from 🤖 Scout (@scout): The build is green.')).toEqual([{ kind: 'botMessage', from: 'Scout', text: 'The build is green.', isNote: false }])
    expect(contents(`Cronjob finished.\n\n${internal}`)).toEqual([{ kind: 'result', title: 'Message from Hermes', detail: 'Cronjob finished.' }])
    expect(contents(`${resumed}\n\nFix the layout`)).toEqual([{ kind: 'notice', text: resumedNotice }])
    expect(news([message('user', 'Message from 🤖 Scout (@scout): Ready?'), message('assistant', 'Yes.')])).toEqual([])
  })

  it('never take what you typed or pasted', () => {
    for (const text of [
      `Look what it said:\n${internal}\nWhy is that there?`,
      '[Bob] posted a card on the fridge',
      '[bob posted a card here]',
      '[bob posted a card 0123456789abcdef] ok',
      '[Cronjob "backup" output — was empty]\n\nWhy?',
      'Message from 🤖 me: hello',
      '[System note: Your previous turn was interrupted mid-run, I think]'
    ]) {
      expect(contents(text)).toEqual(user(text))
    }
    expect(pluginInLine('[Bob] posted a card on the fridge')).toBeNull()
  })

  it('leave a row with a real kind to that kind', () => {
    for (const text of ['[platforms/discord posted a card 0123456789abcdef]', `${routineHeader}\n\nThree meetings today.`, 'Message from 🤖 Scout (@scout): Ready?', `Cronjob finished.\n\n${internal}`]) {
      expect(contents(text, 'skill_invocation')).toEqual(user(text))
    }
  })
})
