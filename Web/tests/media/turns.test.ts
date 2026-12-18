import { describe, expect, it } from 'vitest'
import { TurnDetector, MicWatch } from '@/model/voice/turnDetector'
import { SpokenReply, splitSentences } from '@/model/voice/spokenReply'
import { appendChunks, delegationText } from '@/model/voice/liveCall'
import { resolveCallEngine } from '@/model/voice/callSettings'
import { liveHistory } from '@/model/voice/voiceLive'

describe('TurnDetector', () => {
  it('starts a turn once a voice lasts, and ends it after a quiet second', () => {
    const detector = new TurnDetector()
    expect(detector.heard(0.6, 0)).toBeNull()
    expect(detector.heard(0.6, 0.1)).toBeNull()
    expect(detector.heard(0.6, 0.2)).toBe('started')
    expect(detector.heard(0.1, 0.5)).toBeNull()
    expect(detector.heard(0.1, 1.2)).toBeNull()
    expect(detector.heard(0.1, 1.35)).toBe('ended')
  })

  it('ignores a click too short to be a voice', () => {
    const detector = new TurnDetector()
    expect(detector.heard(0.9, 0)).toBeNull()
    expect(detector.heard(0.1, 0.05)).toBeNull()
    expect(detector.heard(0.9, 0.1)).toBeNull()
    expect(detector.heard(0.1, 0.2)).toBeNull()
  })

  it('needs longer to cut the Bot off, and words heard keep a turn going', () => {
    const detector = new TurnDetector()
    detector.startAfter = TurnDetector.bargeInAfter
    expect(detector.heard(0.6, 0)).toBeNull()
    expect(detector.heard(0.6, 0.3)).toBeNull()
    expect(detector.heard(0.6, 0.45)).toBe('started')
    detector.heardWords(1.4)
    expect(detector.heard(0.1, 2.0)).toBeNull()
    expect(detector.heard(0.1, 2.6)).toBe('ended')
  })
})

describe('MicWatch', () => {
  it('restarts a microphone that went quiet, then gives up after three tries', () => {
    const watch = new MicWatch(0)
    expect(watch.check(true, 0.5)).toBe('fine')
    expect(watch.check(true, 1.6)).toBe('restart')
    const actions = [watch.check(true, 3), watch.check(true, 4.5), watch.check(true, 6), watch.check(true, 7.5), watch.check(true, 9)]
    expect(actions).toContain('giveUp')
  })

  it('stays fine while buffers keep coming', () => {
    const watch = new MicWatch(0)
    for (let time = 0.1; time < 5; time += 0.1) {
      watch.heardBuffer(time)
      expect(watch.check(true, time)).toBe('fine')
    }
  })
})

describe('SpokenReply', () => {
  it('gives each finished sentence once, and the rest at the end', () => {
    const reply = new SpokenReply()
    expect(reply.sentences('The backup finished', false)).toEqual([])
    expect(reply.sentences('The backup finished. It took four', false)).toEqual(['The backup finished.'])
    expect(reply.sentences('The backup finished. It took four minutes', true)).toEqual(['It took four minutes'])
  })

  it('leaves code and Markdown marks unsaid', () => {
    const reply = new SpokenReply()
    const said = reply.sentences('Run **this**:\n```sh\nnpm test\n```\nThen tell me.', true)
    expect(said.join(' ')).not.toContain('npm test')
    expect(said.join(' ')).not.toContain('**')
    expect(said.join(' ')).toContain('Then tell me.')
  })

  it('splits sentences', () => {
    expect(splitSentences('One. Two? Three!')).toEqual(['One.', 'Two?', 'Three!'])
  })
})

describe('GPT-Live', () => {
  it('sends your last words as the prompt, with the spoken exchange as context', () => {
    const { prompt, context } = delegationText([
      { speaker: 'user', text: 'Check the ', endMs: 1000 },
      { speaker: 'user', text: 'backups please', endMs: 2000 },
      { speaker: 'assistant', text: 'On it.', endMs: 3000 }
    ])
    expect(prompt).toBe('Check the backups please')
    expect(context).toBe('User: Check the backups please\nVoice assistant: On it.')
  })

  it('cuts long text into appends at sentence ends', () => {
    const sentence = `${'word '.repeat(100).trim()}.`
    const chunks = appendChunks(Array.from({ length: 5 }, () => sentence).join(' '))
    expect(chunks.length).toBeGreaterThan(1)
    for (const chunk of chunks) expect(chunk.length).toBeLessThanOrEqual(1_400)
    expect(chunks.join(' ')).toBe(Array.from({ length: 5 }, () => sentence).join(' '))
  })

  it('seeds the voice with the latest turns within its budget', () => {
    const turns = Array.from({ length: 30 }, (_, index) => ({ role: index % 2 ? ('assistant' as const) : ('user' as const), text: `message ${index}` }))
    const history = liveHistory(turns) as Array<{ role: string; content: Array<{ type: string; text: string }> }>
    expect(history).toHaveLength(24)
    expect(history[23]!.content[0]!.text).toBe('message 29')
    expect(history[23]!.content[0]!.type).toBe('output_text')
  })
})

describe('call engine', () => {
  const live = { mode: 'gpt-live', available: true, reason: null, model: 'gpt-realtime', voice: 'marin' }
  it('picks GPT-Live on Automatic only when the gateway is set to it and can run it', () => {
    expect(resolveCallEngine('', live)).toEqual({ kind: 'gptLive' })
    expect(resolveCallEngine('', { ...live, available: false })).toEqual({ kind: 'gateway' })
    expect(resolveCallEngine('', null)).toEqual({ kind: 'gateway' })
    expect(resolveCallEngine('gateway', live)).toEqual({ kind: 'gateway' })
  })

  it('says why GPT-Live can’t run rather than use another engine', () => {
    const engine = resolveCallEngine('gpt-live', { ...live, available: false, reason: 'no OpenAI key' })
    expect(engine.kind).toBe('unavailable')
    expect(engine.kind === 'unavailable' && engine.problem).toContain('no OpenAI key')
  })
})
