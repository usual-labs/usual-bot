/**
 * Sends the log (`Web/src/model/watch`) to its file on the phone, which Swift writes while you record
 * diagnostics (`modules/phone-log`), and tells the rest of the app what Swift noted by itself. Started before
 * anything else, so a failure while the app starts is in it too.
 */
import { AppState } from 'react-native'
import { lineText, onWatch, safeWords, stopwatch, watch } from '@/model/watch/watch'
import { onTrace } from '@/model/report/trace'
import { native } from '../../modules/phone-log'
import { tailscale } from '../phone/tailnet'

const beatMs = 500
/** Later than this, a touch or a word would have waited. */
const lateMs = 250
/** While a line of Swift's is told on: the file has it already. */
let isSwifts = false

export function startRecorder() {
  onWatch((line) => {
    if (!isSwifts) native?.write(lineText(line), line.at)
  })
  native?.addListener('onLine', ({ event, fields, at }) => {
    isSwifts = true
    try {
      watch(event, fields, at)
    } finally {
      isSwifts = false
    }
  })
  onTrace((text, at) => native?.write(`trace ${text}`, at))
  watch('code.start', { engine: 'HermesInternal' in globalThis ? 'hermes' : 'other', dev: __DEV__ })
  hearProblems()
  beat()
}

/** Failures nobody caught, and what the app itself complains about. */
function hearProblems() {
  const errors = (globalThis as { ErrorUtils?: { getGlobalHandler(): (error: unknown, fatal?: boolean) => void; setGlobalHandler(handler: (error: unknown, fatal?: boolean) => void): void } }).ErrorUtils
  const before = errors?.getGlobalHandler()
  errors?.setGlobalHandler((error, fatal) => {
    watch('problem.error', { words: safeWords(error), fatal: fatal === true, where: placeOf(error) })
    before?.(error, fatal)
  })
  const engine = (globalThis as { HermesInternal?: { enablePromiseRejectionTracker?(options: object): void } }).HermesInternal
  if (!__DEV__) engine?.enablePromiseRejectionTracker?.({ allRejections: true, onUnhandled: (_id: number, error: unknown) => watch('problem.rejection', { words: safeWords(error), where: placeOf(error) }) })
  for (const level of ['warn', 'error'] as const) {
    const write = console[level].bind(console)
    console[level] = (...given: unknown[]) => {
      watch('problem.console', { level, words: safeWords(given.map((item) => (item instanceof Error ? `${item.name}: ${item.message}` : typeof item === 'string' ? item : typeof item)).join(' ')) })
      write(...given)
    }
  }
}

/** The first place in the app's own code, as `name:column`: a release has one long line. */
function placeOf(error: unknown): string | null {
  const stack = error instanceof Error ? (error.stack ?? '') : ''
  return /at (\S+) \(\S+?(\d+)\)/.exec(stack)?.slice(1).join(':') ?? null
}

/** Whether the app's own code keeps up: a beat that comes late is a moment nothing answered. */
function beat() {
  let timer: ReturnType<typeof setTimeout> | null = null
  const next = () => {
    const ms = stopwatch()
    timer = setTimeout(() => {
      const late = ms() - beatMs
      if (late > lateMs) watch('code.late', { ms: late })
      next()
    }, beatMs)
  }
  const follow = (state: string | null | undefined) => {
    if (timer) clearTimeout(timer)
    timer = null
    // Off screen iOS slows everything down, which isn't lateness.
    if (state === 'active') next()
  }
  follow(AppState.currentState)
  AppState.addEventListener('change', follow)
}

/** Keeps the app going for `reason` after you leave it, for as long as iOS gives (about 30 s). */
export async function staying<T>(reason: string, work: () => Promise<T>): Promise<T> {
  const ms = stopwatch()
  const rest = tailscale.hold()
  const id = await native?.stay(reason)
  watch('stay.start', { reason })
  try {
    return await work()
  } finally {
    watch('stay.end', { reason, ms: ms() })
    // First, so the time it takes to close begins before this ends.
    rest()
    if (id !== undefined) void native?.leave(id)
  }
}
