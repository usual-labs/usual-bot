/**
 * The box's state shared with the conversation (src/features/composer/composerState.ts), the
 * rewind question's words (port of UsualUITests/RewindRequestTests.swift) and the model list.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { composerShown, composerState } from '@/features/composer/composerState'
import { isBotDefault, modelGroups, promptCacheWords, shortModel, takesReasoning } from '@/features/composer/modelChoices'
import { quoteOfMessage } from '@/features/composer/quotes'
import { editingLabel, type RewindRequest, rewindConfirmLabel, rewindMessage, rewindTitle } from '@/features/composer/rewind'
import { makeDemoGateway } from '@/demo'
import type { ChatModelProvider } from '@/model/chat/chatModel'
import type { RewindCost } from '@/model/chat/threadEdit'
import { needsConfirmation } from '@/model/chat/threadEdit'
import type { TranscriptItem } from '@/model/chat/transcriptItem'

const summary = { id: 'demo-work', name: 'Work', address: 'https://hermes.example.com', signedIn: true }

function demo() {
  const model = makeDemoGateway(summary, Date.now(), new URLSearchParams())
  model.start()
  return model
}

const userItems = (items: readonly TranscriptItem[]) => items.filter((item) => item.content.kind === 'user')

describe('ComposerState', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('edits a message of yours: its text in the box, quotes gone, the box asked to focus', () => {
    const model = demo()
    const thread = model.thread('atlas')
    const composer = composerState(model.id, 'atlas')
    model.drafts.setQuotes('atlas', [quoteOfMessage('Atlas', 'Earlier words')])
    const focus = composer.focusRequests
    const last = thread.lastSent!
    composer.startEditing(model.drafts, last)
    expect(composer.editing).toBe(last.id)
    expect(composer.editText).toBe(last.content.kind === 'user' ? last.content.text : '')
    expect(model.drafts.quotes('atlas')).toEqual([])
    expect(composer.focusRequests).toBe(focus + 1)

    // Reply on a message stops the edit and quotes it.
    composer.reply(model.drafts, quoteOfMessage('Atlas', 'Something to answer'))
    expect(composer.editing).toBeNull()
    expect(model.drafts.quotes('atlas').map((quote) => quote.excerpt)).toEqual(['Something to answer'])
  })

  it('asks before an edit that reaches back, and replaces the message once you say yes', async () => {
    const model = demo()
    const thread = model.thread('atlas')
    // Atlas's demo message that wasn't sent would hold the new one behind it (`threadOutbox.ts`).
    thread.queue = []
    const composer = composerState(model.id, 'atlas')
    const earlier = userItems(thread.state.items)[0]
    const cost = thread.rewindCost(earlier)!
    expect(cost.reachesBack).toBe(true)
    expect(needsConfirmation(cost)).toBe(true)

    composer.startEditing(model.drafts, earlier)
    composer.setEditText('A better question')
    composer.askRewind({ request: { kind: 'edit', item: earlier, text: 'A better question' }, cost })
    composer.cancelRewind()
    // No keeps the edit and its words.
    expect(composer.rewind).toBeNull()
    expect(composer.editText).toBe('A better question')

    composer.askRewind({ request: { kind: 'edit', item: earlier, text: 'A better question' }, cost })
    composer.confirmRewind(thread)
    await vi.advanceTimersByTimeAsync(0)
    expect(composer.editing).toBeNull()
    expect(composer.editText).toBe('')
    const users = userItems(thread.state.items)
    expect(users[users.length - 1].content).toEqual({ kind: 'user', text: 'A better question' })
  })

  it('keeps files and the edit only while its chat is on screen', () => {
    const model = demo()
    const atlas = composerState(model.id, 'atlas')
    composerShown(model.id, 'atlas')
    atlas.addAttachments([{ id: 'a', name: 'notes.txt', data: new Blob(['hi']) }])
    atlas.sent([])
    expect(atlas.attachments).toHaveLength(1)
    composerShown(model.id, 'atlas')
    expect(atlas.attachments).toHaveLength(1)
    composerShown(model.id, 'forge')
    expect(atlas.attachments).toEqual([])
  })

  it('takes out only the files that went', () => {
    const composer = composerState('elsewhere', 'scout')
    const first = { id: '1', name: 'a.txt', data: new Blob(['a']) }
    const second = { id: '2', name: 'b.txt', data: new Blob(['b']) }
    composer.addAttachments([first, second])
    composer.sent([first])
    expect(composer.attachments).toEqual([second])
  })
})

describe('a drop read after you left its chat', () => {
  it('isn’t attached, and the chat you’re in says so', () => {
    const model = demo()
    composerShown(model.id, 'atlas')
    const atlas = composerState(model.id, 'atlas')
    const forge = composerState(model.id, 'forge')
    const file = { id: '1', name: 'chart.png', data: new Blob(['x']) }
    atlas.take({ attachments: [file], notice: null })
    expect(atlas.attachments).toEqual([file])
    composerShown(model.id, 'forge')
    atlas.take({ attachments: [file], notice: null })
    expect(atlas.attachments).toEqual([])
    expect(forge.notice).toBe('“chart.png” isn’t attached: you left the chat it was dropped on.')
    forge.take({ attachments: [file], notice: null })
    expect(forge.notice).toBeNull()
    composerShown(model.id, 'atlas')
    expect(forge.attachments).toEqual([])
  })
})

describe('the rewind question', () => {
  const cost = (messages: number, reachesBack: boolean, fromHermes = 0, steps = 0): RewindCost => ({ messages, fromHermes, steps, reachesBack })
  const item: TranscriptItem = { id: 0, content: { kind: 'user', text: 'Plan my week' } } as TranscriptItem

  it('says how much an earlier edit removes, and that it can’t come back', () => {
    const request: RewindRequest = { request: { kind: 'edit', item, text: 'Plan my month' }, cost: cost(6, true, 1) }
    expect(rewindTitle(request)).toBe('Replace this message and remove the 6 after it?')
    const message = rewindMessage(request, 'Scout')
    expect(message).toContain('can’t be undone')
    expect(message).toContain('One of them is from Hermes')
    expect(message).toContain('what Scout already did stays done')
    expect(rewindConfirmLabel(request)).toBe('Replace and Remove')
    expect(editingLabel(request.cost)).toBe('Editing a message. The 6 after it go too.')
  })

  it('says the Bot’s steps stay done when trying again', () => {
    const acted = cost(1, false, 0, 2)
    expect(needsConfirmation(acted)).toBe(true)
    expect(needsConfirmation(cost(1, false))).toBe(false)
    const request: RewindRequest = { request: { kind: 'tryAgain' }, cost: acted }
    expect(rewindTitle(request)).toBe('Try this reply again?')
    expect(rewindMessage(request, 'Scout')).toContain('That stays done, and it may do it again.')
    expect(editingLabel(acted)).toBe('Editing your last message')
  })
})

describe('the model list', () => {
  const providers: ChatModelProvider[] = [
    { slug: 'openrouter', name: 'OpenRouter', models: ['x-ai/grok-5', 'openai/gpt-6'], withoutReasoning: ['openai/gpt-6'] },
    { slug: 'anthropic', name: 'Anthropic', models: ['claude-opus'], withoutReasoning: [] }
  ] as ChatModelProvider[]

  it('puts the chat’s provider first, with its model even when the shortlist leaves it out', () => {
    const groups = modelGroups(providers, { name: 'claude-sonnet', provider: 'anthropic' }, '')
    expect(groups.map((group) => group.provider.slug)).toEqual(['anthropic', 'openrouter'])
    expect(groups[0].models).toEqual(['claude-sonnet', 'claude-opus'])
  })

  it('searches models and providers by every word', () => {
    const groups = modelGroups(providers, { name: 'claude-opus', provider: 'anthropic' }, 'router grok')
    expect(groups.map((group) => group.models)).toEqual([['x-ai/grok-5']])
  })

  it('reads names, defaults, thinking and the prompt cache', () => {
    expect(shortModel('x-ai/grok-5')).toBe('Grok 5')
    expect(shortModel('nousresearch/Hermes-4-405B')).toBe('Hermes-4-405B')
    expect(isBotDefault({ model: 'claude-opus', provider: 'anthropic' }, 'claude-opus', 'anthropic')).toBe(true)
    expect(isBotDefault({ model: 'claude-opus' }, 'claude-opus', 'openrouter')).toBe(true)
    expect(isBotDefault(undefined, 'claude-opus', 'anthropic')).toBe(false)
    expect(takesReasoning(providers, { name: 'openai/gpt-6', provider: 'openrouter' })).toBe(false)
    expect(takesReasoning(providers, { name: 'unknown', provider: 'elsewhere' })).toBe(true)
    expect(promptCacheWords(0, 1)).toBe('Prompt cache cold: the next message costs full price')
    expect(promptCacheWords(30_000, 0)).toBe('Prompt cached for under a minute more')
    expect(promptCacheWords(5 * 60_000, 0)).toBe('Prompt cached for 5 more min')
  })
})
