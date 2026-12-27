/**
 * Port of ComposerBarTests.swift: the bars above the message box, in their order on a phone and in
 * a wide window, and what the empty box says.
 */
import { describe, expect, it } from 'vitest'
import { orderedBars } from '@/features/composer/ComposerBars'
import { composerPlaceholder } from '@/features/composer/placeholder'
import type { ChatThread } from '@/model/chat/ChatThread'

const kinds = (list: string[], phone: boolean) => orderedBars(list.map((kind) => ({ kind })), phone).map((bar) => bar.kind)

describe('the bars above the message box', () => {
  const all = ['allowed', 'planLimit', 'sideQuestions', 'queue', 'processes', 'goal', 'connection', 'stopFailed', 'branches', 'backgroundTasks']

  it('puts what waits on you first on a phone, and the notices last', () => {
    expect(kinds(all, true)).toEqual(['stopFailed', 'connection', 'queue', 'backgroundTasks', 'goal', 'processes', 'branches', 'sideQuestions', 'planLimit', 'allowed'])
    expect(kinds(['goal', 'sideQuestionAnswered'], true)).toEqual(['sideQuestionAnswered', 'goal'])
  })

  it('keeps the order the stack has always had in a wide window, Stop’s failure beside Stop', () => {
    expect(kinds(all, false)).toEqual(['connection', 'planLimit', 'goal', 'backgroundTasks', 'processes', 'branches', 'sideQuestions', 'queue', 'stopFailed', 'allowed'])
  })

  it('puts a bar it doesn’t know last, in the order it came', () => {
    expect(kinds(['later', 'goal', 'last'], false)).toEqual(['goal', 'later', 'last'])
  })
})

describe('what the empty box says', () => {
  const thread = (overrides: Partial<{ isAttached: boolean; approvals: unknown[]; questionTheBoxAnswers: unknown; isRunning: boolean }>) => {
    const { isAttached = true, approvals = [], questionTheBoxAnswers = null, isRunning = false } = overrides
    return { isAttached, approvals, questionTheBoxAnswers, state: { isRunning } } as unknown as ChatThread
  }

  it('says what a message does now', () => {
    expect(composerPlaceholder(thread({ isAttached: false }), 'Forge')).toBe('Connecting…')
    expect(composerPlaceholder(thread({ approvals: [{}], isRunning: true }), 'Forge')).toBe('Answer the card above')
    expect(composerPlaceholder(thread({ questionTheBoxAnswers: {}, isRunning: true }), 'Forge')).toBe('Answer Forge')
    expect(composerPlaceholder(thread({ isRunning: true }), 'Forge')).toBe('Tell Forge more')
    expect(composerPlaceholder(thread({}), 'Forge')).toBe('Ask Forge')
  })
})
