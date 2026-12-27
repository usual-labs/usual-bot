/** Port of UsualUITests/CallTrayTests.swift: what the tray says and draws. */
import { describe, expect, it } from 'vitest'
import { agentColors, avatarStyle } from '@/components/avatar/avatarStyle'
import { barCount, contrast, readableOn, syllable, trayBarHeight, trayClock, trayLine, voiceLook } from '@/features/voice/trayLook'
import { CallClock } from '@/model/voice/callClock'
import type { CallSession } from '@/model/voice/callSession'

const session = (more: Record<string, unknown> = {}) => ({ call: null, engine: null, problem: null, wantsSettings: false, hasOwn: false, cameFromGateway: false, clock: new CallClock(), ...more }) as unknown as CallSession
const on = (kind: string, more: Record<string, unknown> = {}) => ({ phase: { kind }, muted: false, notice: null, ...more })

describe('the call tray', () => {
  it('shows what the call is doing', () => {
    expect(voiceLook(session())).toBe('connecting')
    expect(voiceLook(session({ problem: 'No microphone' }))).toBe('flat')
    expect(voiceLook(session({ call: on('listening') }))).toBe('listening')
    expect(voiceLook(session({ call: on('thinking') }))).toBe('quiet')
    expect(voiceLook(session({ call: on('speaking') }))).toBe('speaking')
    expect(voiceLook(session({ call: on('speaking', { muted: true }) }))).toBe('muted')
    expect(voiceLook(session({ call: on('failed', { muted: true }) }))).toBe('flat')
  })

  it('keeps the time, and dashes for a call that failed', () => {
    expect(trayClock(session())).toEqual({ text: 'Connecting…', spoken: 'Connecting', faint: true })
    const clock = new CallClock()
    clock.take('listening', 0)
    expect(trayClock(session({ clock }), 72_000)).toEqual({ text: '1:12', spoken: 'Call time, 1 minute, 12 seconds', faint: false })
    expect(trayClock(session({ clock, problem: 'Lost' }), 72_000)).toEqual({ text: '–:––', spoken: 'Call failed', faint: true })
  })

  it('says what’s wrong, a failure first, and offers only what can help', () => {
    expect(trayLine(session())).toBeNull()
    // GPT-Live can't run: another engine, not another try.
    expect(trayLine(session({ problem: 'No sign-in', wantsSettings: true }))).toEqual({ text: 'No sign-in', tryAgain: false, useGateway: true, useOnDevice: false })
    expect(trayLine(session({ problem: 'Lost', engine: 'gateway' }))).toEqual({ text: 'Lost', tryAgain: true, useGateway: false, useOnDevice: false })
    expect(trayLine(session({ engine: 'gateway', call: on('listening', { notice: 'notHeard' }) }))).toMatchObject({ tryAgain: false, useGateway: false })
  })

  it('offers this device’s speech and the gateway’s as ways on, where the device has its own', () => {
    const own = (more: Record<string, unknown>) => trayLine(session({ hasOwn: true, ...more }))
    expect(own({ problem: 'Lost', engine: 'gateway' })).toMatchObject({ useOnDevice: true, useGateway: false })
    expect(own({ problem: 'Off', engine: 'onDevice' })).toMatchObject({ useOnDevice: false, useGateway: false })
    expect(own({ problem: 'Off', engine: 'onDevice', cameFromGateway: true })).toMatchObject({ useGateway: true })
    expect(own({ engine: 'onDevice', call: on('listening', { notice: 'notHeard', hearingLanguage: 'Swedish (Sweden)' }) })).toEqual({
      text: 'No words heard in Swedish (Sweden). Check the language in call settings, or move closer to the microphone.',
      tryAgain: false,
      useGateway: true,
      useOnDevice: false
    })
  })

  it('draws bars from the right, dots when quiet, and never past the row', () => {
    expect(barCount(100)).toBe(13)
    expect(barCount(0)).toBe(0)
    const heard = [0, 0.5, 1]
    const at = (look: 'listening' | 'speaking' | 'quiet', age: number, still = false) => trayBarHeight(look, age, { heard, step: 40, still })
    expect([at('listening', 0), at('listening', 1), at('listening', 2), at('listening', 9)]).toEqual([22, 13, 4, 4])
    expect(at('quiet', 0)).toBe(4)
    expect(at('speaking', 3, true)).toBeCloseTo(12.46)
    const voice = Array.from({ length: 200 }, (_, n) => syllable(n))
    expect(voice.every((level) => level >= 0 && level <= 1)).toBe(true)
    expect(voice.some((level) => level === 0) && voice.some((level) => level > 0.6)).toBe(true)
  })

  it('keeps every Bot’s colour readable on the tray, light and dark', () => {
    const grounds = [0xe8, 0x26].map((value) => ({ red: value / 255, green: value / 255, blue: value / 255 }))
    const palette = agentColors.map((hex) => ({ red: (hex >> 16) / 255, green: ((hex >> 8) & 255) / 255, blue: (hex & 255) / 255 }))
    for (const ground of grounds) for (const rgb of palette) expect(contrast(readableOn(rgb, ground), ground)).toBeGreaterThanOrEqual(4.5)
    expect(avatarStyle('forge').paletteIndex).toBeLessThan(palette.length)
  })
})
