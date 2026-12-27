import { describe, expect, it, vi } from 'vitest'
import { jumped, scrollFrames } from '@/model/watch/chatWatch'
import { sendLog } from '@/model/watch/deviceLog'
import { lateBeat, requestShape } from '@/model/watch/pageWatch'
import { underrunMs } from '@/model/watch/voiceWatch'
import { onWatch, watch } from '@/model/watch/watch'
import type { DesktopLogLine } from '@shared/desktopTrials'

describe('the page’s own lines', () => {
  it('call a late beat late only while the page shows, and a sleep a pause', () => {
    expect(lateBeat(1_100, false)).toBeNull()
    expect(lateBeat(1_600, false)).toEqual({ event: 'code.late', ms: 600 })
    expect(lateBeat(1_600, true)).toBeNull()
    expect(lateBeat(9_000, true)).toEqual({ event: 'code.slowed', ms: 8_000 })
    expect(lateBeat(3_600_000, false)?.event).toBe('code.paused')
  })

  it('name a request by its kind, never by its gateway, chat or address', () => {
    const origin = 'http://127.0.0.1:8123'
    expect(requestShape(`${origin}/api/gateways/3f1c/http/api/sessions/secret-chat?q=words`, origin)).toBe('gateway.http.sessions')
    expect(requestShape(`ws://127.0.0.1:8123/api/gateways/3f1c/socket?path=${encodeURIComponent('/api/audio/transcribe/stream?x=1')}`, origin)).toBe('socket.audio.transcribe')
    expect(requestShape(`${origin}/assets/index-abc.js`, origin)).toBe('page')
    expect(requestShape('https://hermes.example.com/anything', origin)).toBe('elsewhere')
    expect(requestShape('not an address', origin)).toBeNull()
  })

  it('count a scroll’s late frames against the screen’s own rate', () => {
    const at = (gaps: number[]) => gaps.reduce((times, gap) => [...times, times.at(-1)! + gap], [0])
    expect(scrollFrames(at([8, 8, 8, 8, 8, 8, 8, 8, 8, 40]))).toEqual({ frames: 10, latePercent: 10, worstMs: 40 })
    expect(scrollFrames(at([16.7, 16.7, 16.7, 16.7])).latePercent).toBe(0)
    // Late all the way through has no good frame to measure against.
    expect(scrollFrames(at([33, 33, 33, 33])).latePercent).toBe(100)
    expect(scrollFrames([5])).toEqual({ frames: 0, latePercent: 0, worstMs: 0 })
  })

  it('call it a jump only when the messages moved by themselves', () => {
    expect(jumped({ offset: 100, atEnd: false }, { offset: 160, atEnd: false })).toBe(60)
    expect(jumped({ offset: 100, atEnd: true }, { offset: 40, atEnd: true })).toBeNull()
    expect(jumped({ offset: 100, atEnd: false }, { offset: 102, atEnd: false })).toBeNull()
  })

  it('call a short silence in the Bot’s voice an underrun, and a long one a new reply', () => {
    expect(underrunMs(10, 10.12)).toBe(120)
    expect(underrunMs(10, 9.9)).toBeNull()
    expect(underrunMs(10, 14)).toBeNull()
    expect(underrunMs(0, 0.5)).toBeNull()
  })
})

describe('the page’s log', () => {
  it('goes to the app in batches, and the app’s own lines don’t go round', () => {
    vi.useFakeTimers()
    const sent: DesktopLogLine[][] = []
    let fromApp: (lines: DesktopLogLine[]) => void = () => undefined
    const stop = sendLog({ window: 'main', log: (lines) => void sent.push(lines), onLines: (handler) => ((fromApp = handler), () => undefined) })
    const heard: string[] = []
    const stopHearing = onWatch((line) => heard.push(line.event))
    watch('chat.shown', { ms: 120 })
    watch('scroll.done')
    expect(sent).toEqual([])
    vi.advanceTimersByTime(600)
    expect(sent.map((lines) => lines.map((line) => line.event))).toEqual([['chat.shown', 'scroll.done']])
    fromApp([{ at: 5, event: 'sample', fields: { memory_mb: 300 } }])
    vi.advanceTimersByTime(600)
    expect(heard).toEqual(['chat.shown', 'scroll.done', 'sample'])
    expect(sent).toHaveLength(1)
    // A failure doesn't wait: the page may be about to go.
    watch('problem.error', { words: 'x' })
    expect(sent).toHaveLength(2)
    stopHearing()
    stop()
    vi.useRealTimers()
  })
})
