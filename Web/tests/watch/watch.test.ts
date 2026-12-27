import type { GatewayEvent } from '@vendor/hermes/gateway-events'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Link } from '@/gateway/link'
import { TurnWatch, watchLink } from '@/model/watch/gatewayWatch'
import { measuredWords, type TrialRun, Trials } from '@/model/watch/trials'
import { lineText, onWatch, safeWords, watch } from '@/model/watch/watch'

const heard: string[] = []
const stop = onWatch((line) => heard.push(lineText(line)))
afterEach(() => {
  heard.length = 0
  vi.useRealTimers()
})

describe('a failure’s words', () => {
  it('lose what could be private', () => {
    expect(safeWords(new Error('Couldn’t reach https://hermes.example.com:9119/api at 100.101.102.103:9119'))).toBe('Error: Couldn’t reach <address> at <address>')
    expect(safeWords(new Error('No Bot named “Juno” for someone@example.com in /Users/someone/notes.txt'))).toBe('Error: No Bot named <quoted> for <email> in <path>')
    expect(safeWords('mac-mini.example.ts.net refused key_0123456789abcdefghijklmnop')).toBe('<address> refused <id>')
    expect(safeWords(new TypeError('undefined is not a function (GatewayModel.ts:12)'))).toBe('TypeError: undefined is not a function (GatewayModel.ts:12)')
  })
})

describe('a gateway’s calls', () => {
  it('are written with their time and never what was in them', async () => {
    const link = { status: 'online', offlineSince: null, hasNetwork: true, subscribe: () => () => undefined, onEvent: () => () => undefined, request: async (method: string) => (method === 'bad' ? Promise.reject(new Error('no “secret”')) : 'fine') } as unknown as Link
    watchLink(link)
    watchLink(link)
    await link.request('session.history', { session_id: 'chat-1234', text: 'hello there' })
    await expect(link.request('bad')).rejects.toThrow()
    const calls = heard.filter((line) => line.startsWith('call.')).map((line) => line.replace(/ms=\d+/, 'ms=1'))
    expect(calls).toEqual(['call.done method=session.history ms=1 behind=0 chat=1234', 'call.failed method=bad ms=1 behind=0 words="Error: no <quoted>"'])
  })
})

describe('a reply', () => {
  it('is timed from the message that asked for it', () => {
    let now = 0
    const turns = new TurnWatch(() => now)
    const say = (type: string, at: number, text?: string) => {
      now = at
      turns.heard({ type, session_id: 'chat-1234', payload: { text } } as unknown as GatewayEvent)
    }
    turns.submitted('chat-1234')
    say('message.start', 400)
    say('message.delta', 900, 'Hel')
    say('message.delta', 2900, 'lo')
    say('message.complete', 3000)
    expect(heard).toEqual(['turn.start chat=1234 wait_ms=400', 'turn.first chat=1234 ms=900', 'turn.done chat=1234 ms=3000 first_ms=900 pieces=2 chars=5 gap_ms=2000 tools=0'])
  })
})

describe('a trial', () => {
  it('measures what the log says while it runs, and goes on after the app starts again', () => {
    vi.useFakeTimers()
    let saved: TrialRun[] = []
    const store = { read: () => structuredClone(saved), write: (runs: TrialRun[]) => (saved = structuredClone(runs)) }
    const list = [{ id: 'long-chat', number: 2, title: 'Longest chat', steps: [], passes: '' }]
    const trials = new Trials(list, store)
    watch('hang', { ms: 900 })
    trials.start('long-chat')
    watch('hang', { ms: 300 })
    watch('chat.shown', { ms: 80 })
    watch('sample', { memory_mb: 210, battery: 80, heat: 'fair' })
    trials.mark()
    const again = new Trials(list, store)
    expect(again.running?.trial).toBe('long-chat')
    trials.end('wrong', ' jumped once ')
    expect(saved[0]).toMatchObject({ verdict: 'wrong', note: 'jumped once', measures: { hangs: 1, worstHang: 300, marks: 1 } })
    expect(measuredWords(saved[0]!.measures)).toEqual(['Chats opened in 80 ms, slowest 80 ms', 'Froze 1×, longest 300 ms', 'Memory up to 210 MB', 'Got warm (fair)', '1 moment marked'])
  })
})

it('costs nothing with nobody listening', () => {
  stop()
  watch('hang', { ms: 1 })
  expect(heard).toEqual([])
})
