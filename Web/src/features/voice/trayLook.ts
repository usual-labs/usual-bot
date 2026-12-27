/**
 * Port of the numbers and colours in UsualUI/Call/CallTrayParts.swift: what the tray's voice, clock
 * and buttons show for a call, kept apart from drawing so a test can read them.
 */
import { agentColors, avatarStyle, cssRGB, parseCSSColor, type RGB } from '@/components/avatar/avatarStyle'
import { callClock, spokenClock } from '@/model/voice/callClock'
import type { CallSession } from '@/model/voice/callSession'
import { noticeText } from '@/model/voice/callWatch'

export type VoiceLook = 'connecting' | 'quiet' | 'listening' | 'speaking' | 'muted' | 'flat'

export function voiceLook(session: CallSession): VoiceLook {
  const phase = session.call?.phase.kind ?? 'starting'
  if (phase === 'starting') return session.problem === null ? 'connecting' : 'flat'
  if (phase === 'failed' || phase === 'ended') return 'flat'
  if (session.call?.muted) return 'muted'
  return phase === 'listening' ? 'listening' : phase === 'thinking' ? 'quiet' : 'speaking'
}

/** The call can't run, or stopped working: nothing to mute, no time to show. */
export const callFailed = (session: CallSession) => session.problem !== null

/** The clock's words: `spoken` for a screen reader. */
export function trayClock(session: CallSession, now = Date.now()): { text: string; spoken: string; faint: boolean } {
  if (callFailed(session)) return { text: '–:––', spoken: 'Call failed', faint: true }
  const seconds = session.clock.seconds(now)
  // ellipsis: under way, nothing to press
  if (seconds === null) return { text: 'Connecting…', spoken: 'Connecting', faint: true }
  return { text: callClock(seconds), spoken: `Call time, ${spokenClock(seconds)}`, faint: false }
}

export interface TrayLine {
  text: string
  /** Start it again; not where another engine is what's needed. */
  tryAgain: boolean
  /** Go on with the Bot's own speech on Hermes. Nothing falls back on its own: you chose where your voice goes. */
  useGateway: boolean
  /** Go on with this device's own speech, where it has any. */
  useOnDevice: boolean
}

/** The line above the tray's row: a failure first, else what the call can't hear. */
export function trayLine(session: CallSession): TrayLine | null {
  const { engine, hasOwn, wantsSettings } = session
  if (session.problem !== null) {
    // Beside this device's own speech, the gateway's is offered only as the way back to it.
    const useGateway = hasOwn ? engine === 'onDevice' && session.cameFromGateway : engine === 'gptLive' || wantsSettings
    return { text: session.problem, tryAgain: !wantsSettings, useGateway, useOnDevice: hasOwn && (wantsSettings || engine === 'gateway' || engine === 'gptLive') }
  }
  const notice = session.call?.notice ?? null
  if (notice === null) return null
  return { text: noticeText(notice, session.call?.hearingLanguage), tryAgain: false, useGateway: engine === (hasOwn ? 'onDevice' : 'gptLive'), useOnDevice: hasOwn && engine === 'gateway' }
}

/** Bars and dots: 4 px wide, 8 px apart. */
export const barWidth = 4
export const barPitch = 8

/** How many bars `width` holds. */
export const barCount = (width: number) => Math.max(0, Math.floor((width + barPitch - barWidth) / barPitch))

/** A made-up voice, 0…1 for bar `n`: syllables of a few bars, with breaths between some. */
export function syllable(n: number): number {
  const noise = (value: number) => {
    const x = Math.sin(value * 12.9898) * 43758.5453
    return x - Math.floor(x)
  }
  const length = 4
  const group = Math.floor(n / length)
  if (noise(group) <= 0.25) return 0
  const within = n - group * length + 0.5
  const shape = Math.sin((Math.PI * within) / length)
  return (0.35 + 0.65 * noise(group + 101)) * shape * (0.75 + 0.25 * noise(n + 7))
}

/** A bar's height in px. From the right: age 0 is the newest. */
export function trayBarHeight(look: VoiceLook, age: number, options: { heard: readonly number[]; step: number; still: boolean }): number {
  const { heard, step, still } = options
  const level = look === 'listening' ? (heard[heard.length - 1 - age] ?? 0) : look === 'speaking' ? (still ? 0.47 : syllable(step - age)) : 0
  return Math.min(Math.max(4, 4 + 18 * level), 22)
}

function luminance(rgb: RGB): number {
  const linear = (value: number) => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
  return 0.2126 * linear(rgb.red) + 0.7152 * linear(rgb.green) + 0.0722 * linear(rgb.blue)
}

export function contrast(a: RGB, b: RGB): number {
  const [light, dark] = [Math.max(luminance(a), luminance(b)), Math.min(luminance(a), luminance(b))]
  return (light + 0.05) / (dark + 0.05)
}

/** `rgb` moved towards white on a dark `ground`, or black on a light one, only as far as 4.5:1 needs. */
export function readableOn(rgb: RGB, ground: RGB): RGB {
  const lighten = luminance(ground) < 0.18
  let color = rgb
  for (let step = 0; step < 60 && contrast(color, ground) < 4.5; step++) {
    const move = (value: number) => (lighten ? value + (1 - value) * 0.05 : value * 0.95)
    color = { red: move(color.red), green: move(color.green), blue: move(color.blue) }
  }
  return color
}

const grey = (value: number): RGB => ({ red: value / 255, green: value / 255, blue: value / 255 })
const fromHex = (value: number): RGB => ({ red: ((value >> 16) & 0xff) / 255, green: ((value >> 8) & 0xff) / 255, blue: (value & 0xff) / 255 })

/** The Bot's colour on the tray, light and dark. */
export function voiceTints(id: string, tint?: string): { light: string; dark: string } {
  const rgb = (tint ? parseCSSColor(tint) : null) ?? fromHex(agentColors[avatarStyle(id).paletteIndex]!)
  return { light: cssRGB(readableOn(rgb, grey(0xe8))), dark: cssRGB(readableOn(rgb, grey(0x26))) }
}
