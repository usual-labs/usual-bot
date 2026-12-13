/** Port of ChatModelTests.swift's thinking levels: what a model's catalog entry offers (Hermes 1.0). */
import { describe, expect, it } from 'vitest'
import { shortModel } from '@/features/composer/modelChoices'
import { levelsFor, modelLevels, nearestLevel, parseChatModelProvider, shownReasoning } from '@/model/chat/chatModel'

const provider = parseChatModelProvider({
  slug: 'openai',
  name: 'OpenAI',
  models: ['gpt-5.1', 'o5', 'gpt-4o', 'thinker'],
  capabilities: {
    'gpt-5.1': { reasoning_efforts: ['low', 'medium', 'high'] },
    'gpt-4o': { reasoning: false },
    thinker: { can_disable_reasoning: false, reasoning_efforts: ['Medium', 'XHIGH', 'bogus'] },
    o5: { reasoning_efforts: ['bogus'] }
  }
})!

describe('thinking levels', () => {
  it('offers only the levels a model declares, with Off unless it always thinks', () => {
    expect(levelsFor(provider, 'gpt-5.1')).toEqual(['none', 'low', 'medium', 'high'])
    expect(levelsFor(provider, 'thinker')).toEqual(['medium', 'xhigh'])
    // A list naming no known level, or none at all, means every level.
    expect(levelsFor(provider, 'o5')).toHaveLength(8)
    expect(levelsFor(provider, 'unlisted')).toHaveLength(8)
  })

  it('reads a level the model lacks as the one Hermes sends: the nearest weaker, else the weakest', () => {
    const levels = levelsFor(provider, 'gpt-5.1')
    expect(nearestLevel('xhigh', levels)).toBe('high')
    expect(nearestLevel('minimal', levels)).toBe('low')
    expect(nearestLevel('medium', levels)).toBe('medium')
    // Off never stands in for a level.
    expect(nearestLevel('minimal', ['none', 'high'])).toBe('high')
    expect(nearestLevel('ultra', [])).toBe('ultra')
  })

  it('shows a saved level as the model takes it, and every level before the catalog loads', () => {
    const model = { name: 'gpt-5.1', provider: 'openai', reasoning: 'max' as const }
    expect(shownReasoning([provider], model)).toBe('high')
    expect(shownReasoning([], model)).toBe('max')
    expect(modelLevels([], model)).toHaveLength(8)
    expect(shownReasoning([provider], { name: 'gpt-5.1', provider: 'openai' })).toBeUndefined()
  })

  it('names models as people say them in the model menus', () => {
    expect(shortModel('anthropic/claude-sonnet-5-5')).toBe('Claude Sonnet 5.5')
    expect(shortModel('x-ai/grok-5')).toBe('Grok 5')
    expect(shortModel('nous/Hermes-4-405B')).toBe('Hermes-4-405B')
  })
})
