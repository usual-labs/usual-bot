/** ModelNameTests.swift and ApprovalWordsTests.swift's cases, for the shared ports. */
import { describe, expect, it } from 'vitest'
import { plainDescription, plainWords, waitingAsk, waitingDetail } from '@/model/chat/approvalWords'
import { modelName } from '@/model/chat/modelName'

describe('modelName', () => {
  it('says known families as people do', () => {
    expect(modelName('claude-sonnet-5-5')).toBe('Claude Sonnet 5.5')
    expect(modelName('anthropic/claude-opus-4-1-20250805')).toBe('Claude Opus 4.1')
    expect(modelName('openai/gpt-5.1')).toBe('GPT-5.1')
    expect(modelName('gpt-5.1-codex-mini')).toBe('GPT-5.1 Codex Mini')
    expect(modelName('gemini-3-pro-latest')).toBe('Gemini 3 Pro')
  })

  it('leaves other IDs as they are, minus the vendor folder', () => {
    expect(modelName('nousresearch/Hermes-4-405B')).toBe('Hermes-4-405B')
    expect(modelName('qwen/qwen3-coder')).toBe('qwen3-coder')
  })
})

describe('approval words', () => {
  const command = (description: string) => ({ command: 'rm -rf build', description })

  it('reads a label it knows as what the command does, the narrower rule first', () => {
    expect(plainDescription(command('recursive delete'))).toBe('Deletes files')
    expect(plainWords('SQL DELETE without WHERE')).toBe('Deletes data in a database')
    expect(plainDescription(command('git force push (rewrites remote history)'))).toBe('Overwrites code others share')
  })

  it('shows a label it doesn’t know as Hermes wrote it, capitalized', () => {
    expect(plainDescription(command('something new'))).toBe('Something new')
  })

  it('names the command only in the Advanced view', () => {
    expect(waitingAsk(command('recursive delete'), true)).toBe('Wants to run “rm -rf build”')
    expect(waitingAsk(command('recursive delete'), false)).toBe('Wants to run a command')
    expect(waitingAsk(command('recursive delete'), false, 'Forge')).toBe('Forge wants to run a command')
    expect(waitingDetail(command('recursive delete'), false)).toBe('Deletes files')
    expect(waitingAsk({ kind: 'site', command: '', description: 'example.com' }, false)).toBe('Wants to reach a site')
  })
})
