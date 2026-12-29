import type { WatchFields } from './watch'

/** Chromium's `long-animation-frame`, which TypeScript doesn't know yet. */
export interface LongFrame {
  duration: number
  startTime: number
  blockingDuration: number
  styleAndLayoutStart: number
  scripts: ReadonlyArray<{
    duration: number
    invoker: string
    invokerType: string
    sourceURL: string
    sourceFunctionName: string
    sourceCharPosition: number
    forcedStyleAndLayoutDuration: number
  }>
}

/**
 * What a slow frame spent its time on: our code and which, or the browser laying out and drawing.
 * `at` is a spot in the built file, which the source map of the same commit's build turns into a
 * line. An element's ID, a picture's address and another site's file are left out.
 */
export function slowFrame({ duration, startTime, blockingDuration, styleAndLayoutStart, scripts }: LongFrame, origin: string): WatchFields {
  const worst = [...scripts].sort((one, other) => other.duration - one.duration)[0]
  const sum = (part: 'duration' | 'forcedStyleAndLayoutDuration') => Math.round(scripts.reduce((total, script) => total + script[part], 0))
  return {
    ms: Math.round(duration),
    blocked_ms: Math.round(blockingDuration),
    code_ms: sum('duration'),
    // Laid out in the middle of our code, because it asked how big something was.
    measure_ms: sum('forcedStyleAndLayoutDuration'),
    draw_ms: styleAndLayoutStart > 0 ? Math.round(startTime + duration - styleAndLayoutStart) : 0,
    ...(worst && { by: starter(worst.invokerType, worst.invoker), at: place(worst, origin), worst_ms: Math.round(worst.duration) })
  }
}

/** `BUTTON.onclick`, `WebSocket.onmessage`, `TimerHandler:setTimeout`. */
function starter(type: string, invoker: string): string {
  const words = invoker.replace(/[#[].*(?=\.on\w+$)/, '')
  return !type.endsWith('-script') && /^[\w.:-]{1,60}$/.test(words) ? words : type
}

function place({ sourceURL, sourceFunctionName, sourceCharPosition }: LongFrame['scripts'][number], origin: string): string {
  const file = sourceURL.startsWith(`${origin}/`) ? /\/([\w.-]+)(?:\?.*)?$/.exec(sourceURL)?.[1] : undefined
  const name = /^[\w$.<> ]{1,40}$/.test(sourceFunctionName) ? sourceFunctionName : 'unnamed'
  return `${name} ${file ?? 'elsewhere'}:${sourceCharPosition}`
}
