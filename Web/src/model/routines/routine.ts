/** Port of HermesKit/Routines/Routine.swift. */
import { isZone, offsetClock, type RoutineClock } from '@/model/routines/clock'

/** A scheduled job a Bot runs on its own (a Hermes cron job). Dates are milliseconds since 1970. */
export interface Routine {
  id: string
  name: string
  /** How the gateway describes the schedule, e.g. "every monday at 9am" or "0 9 * * 1". */
  schedule: string
  /** Runs on schedule; `false` while paused. */
  isOn: boolean
  /** Finished for good, e.g. a one-off that already ran. */
  isFinished: boolean
  nextRun?: number
  lastRun?: number
  /** The last run failed. */
  lastRunFailed: boolean
  /** What the Bot is asked to do each time. */
  prompt: string
  /** Where the output goes, as the gateway stores it: `local`, `bot-chat:<profile>`, `telegram`… */
  deliver: string
  /** The schedule as text the gateway reads back the same way, for editing. */
  scheduleText: string
  /** Why the last run failed, in the gateway's words. */
  lastError?: string
  /** Runs a script or skills, so it needs no prompt of its own. */
  worksWithoutPrompt: boolean
  /** Why the last run's result couldn't be posted where it goes, in the gateway's words. The run itself may have worked. */
  deliveryError?: string
  /**
   * The last run never started: Hermes's check before a run found something missing, such as a
   * skill that isn't set up. `lastError` says what.
   */
  lastRunBlocked: boolean
  /**
   * The clock its schedule keeps: the zone the job is pinned to, or else the gateway's, read from
   * the offset of its next or last run. Absent when neither says.
   */
  timeZone?: RoutineClock
  /** Stops for good after this many runs (`repeat.times`); absent runs until removed. */
  repeatTimes?: number
  /** Runs counted toward `repeatTimes` so far. */
  repeatCompleted: number
  /** Each run is handed the last one's output: `self` in `context_from`. */
  continuity: boolean
  /** Other routines whose output each run is handed, kept as they are when continuity changes. */
  contextFrom: string[]
  /** What a run missed while the gateway was off does: run once when back (`true`), skip (`false`) or Hermes's default (absent). */
  catchUp?: boolean
  /** A run is going on the gateway now, whoever started it (`live_execution`). */
  isRunningNow: boolean
  /** The last run was stopped before it finished. */
  lastRunCancelled: boolean
  /** `once`, `interval` or `cron`, as the gateway parsed the schedule. */
  scheduleKind?: string
}

type JSONObject = Record<string, unknown>

export const isObject = (value: unknown): value is JSONObject => typeof value === 'object' && value !== null && !Array.isArray(value)
export const str = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined)
/** Swift's `nonBlank`: the text as it is, or `undefined` when it's only spaces. */
export const nonBlank = (value: unknown): string | undefined => (typeof value === 'string' && value.trim() !== '' ? value : undefined)

/** A routine with the defaults the Swift initializer gives. */
export function makeRoutine(fields: Partial<Routine> & Pick<Routine, 'id' | 'name' | 'schedule' | 'isOn'>): Routine {
  return {
    isFinished: false,
    lastRunFailed: false,
    prompt: '',
    deliver: 'local',
    worksWithoutPrompt: false,
    lastRunBlocked: false,
    repeatCompleted: 0,
    continuity: false,
    contextFrom: [],
    isRunningNow: false,
    lastRunCancelled: false,
    ...fields,
    scheduleText: fields.scheduleText ?? fields.schedule
  }
}

/** Reads one job from `/api/cron/jobs`. `null` for anything without an ID. */
export function parseRoutine(job: unknown): Routine | null {
  if (!isObject(job)) return null
  const id = str(job.id)
  if (id === undefined) return null
  const state = str(job.state)
  const schedule = isObject(job.schedule) ? job.schedule : {}
  const display = nonBlank(job.schedule_display) ?? str(schedule.display) ?? str(schedule.expr) ?? ''
  // A one-off's display ("once at 2026-11-02 09:00") doesn't parse again; its time does.
  const editable = str(schedule.kind) === 'once' ? (str(schedule.run_at) ?? display) : display
  const hasSkills = Array.isArray(job.skills) ? job.skills.length > 0 : nonBlank(job.skill) !== undefined
  const status = str(job.last_status) ?? ''
  // Hermes's check before a run refused to start it (`scheduler_preflight.py`): not a failed run,
  // and not a finished one either.
  const blocked = status === 'blocked_config'
  const failed = !blocked && (['error', 'failed'].includes(status) || state === 'error')
  const context = contextList(job.context_from)
  const repeat = isObject(job.repeat) ? job.repeat : {}
  const times = whole(repeat.times) ?? whole(job.repeat)
  return makeRoutine({
    id,
    name: nonBlank(job.name) ?? nonBlank(job.prompt) ?? id,
    schedule: display,
    isOn: job.enabled !== false && state !== 'paused',
    isFinished: state === 'completed',
    nextRun: isoDate(job.next_run_at),
    lastRun: isoDate(job.last_run_at),
    lastRunFailed: failed,
    prompt: str(job.prompt) ?? '',
    deliver: deliverText(job.deliver),
    scheduleText: editable,
    lastError: failed || blocked ? nonBlank(withoutMarker(str(job.last_error))) : undefined,
    worksWithoutPrompt: hasSkills || nonBlank(job.script) !== undefined,
    deliveryError: nonBlank(job.last_delivery_error),
    lastRunBlocked: blocked,
    timeZone: clockOf(job),
    // A count of 0 or less runs forever.
    repeatTimes: times !== undefined && times > 0 ? times : undefined,
    repeatCompleted: whole(repeat.completed) ?? 0,
    continuity: context.some((source) => source.toLowerCase() === 'self'),
    contextFrom: context.filter((source) => source.toLowerCase() !== 'self'),
    catchUp: typeof job.catch_up === 'boolean' ? job.catch_up : undefined,
    isRunningNow: isObject(job.live_execution),
    lastRunCancelled: status === 'cancelled',
    scheduleKind: str(schedule.kind)
  })
}

/** Runs once and is done: a schedule like "in 2h" or a date. */
export function isOneOff(routine: Routine): boolean {
  return routine.scheduleKind === 'once'
}

/** A whole number, as JSON or text. */
function whole(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.round(value)
  if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) return Number(value.trim())
  return undefined
}

/** `context_from` as a list, or IDs in one string. */
function contextList(value: unknown): string[] {
  if (typeof value === 'string') return value.split(',').map((part) => part.trim())
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === 'string')
  return []
}

/** A blocked run's error leads with the marker Hermes files it under: `[blocked_config] …`, or `[blocked_config:silent] …` once it has said so. */
function withoutMarker(error: string | undefined): string | undefined {
  return error?.replace(/^\[blocked_config[^\]]*\]\s*/, '')
}

/**
 * The zone a job is pinned to (`timezone`, Hermes 0.22.6 on), or else the gateway's offset, which
 * its next or last run carries: Hermes writes both in the clock the job keeps.
 */
function clockOf(job: JSONObject): RoutineClock | undefined {
  const name = nonBlank(job.timezone)?.trim()
  if (name !== undefined && isZone(name)) return { kind: 'zone', id: name }
  for (const key of ['next_run_at', 'last_run_at']) {
    const text = nonBlank(job[key])?.trim()
    const clock = text === undefined ? null : offsetClock(text)
    if (clock) return clock
  }
  return undefined
}

/**
 * Python's `isoformat()`: an offset is always present here, microseconds sometimes. Fractions are
 * cut to milliseconds, which every browser reads.
 */
export function isoDate(value: unknown): number | undefined {
  if (typeof value !== 'string' || value.trim() === '') return undefined
  const text = value.trim().replace(/\.(\d{1,3})\d*/, '.$1')
  const time = Date.parse(text)
  return Number.isNaN(time) ? undefined : time
}

/** Hand-edited jobs may hold a list of targets instead of one comma-separated string. */
function deliverText(value: unknown): string {
  if (typeof value === 'string') return nonBlank(value) ?? 'local'
  if (Array.isArray(value)) return nonBlank(value.filter((part): part is string => typeof part === 'string').join(',')) ?? 'local'
  return 'local'
}

/** Where a routine's output goes, in the two choices Usual Bot offers and everything else. */
export type RoutineDelivery =
  /** Posted into the Bot's Bot Chat, the chat Usual Bot shows. The Bot reads it and replies. */
  | { kind: 'thisChat' }
  /** Kept only in the routine's past runs. */
  | { kind: 'pastRunsOnly' }
  /** Filed in the Bot's Inbox, unread until opened (Hermes 0.23.6 and later). */
  | { kind: 'inbox' }
  /** Somewhere Usual Bot doesn't set up itself, like Telegram, kept as the gateway has it. */
  | { kind: 'elsewhere'; raw: string }

export const thisChat: RoutineDelivery = { kind: 'thisChat' }
export const pastRunsOnly: RoutineDelivery = { kind: 'pastRunsOnly' }
export const inbox: RoutineDelivery = { kind: 'inbox' }

export function deliveryOf(deliver: string, profile: string): RoutineDelivery {
  const value = deliver.trim().toLowerCase()
  if (value === '' || value === 'local') return pastRunsOnly
  if (value === 'bot-chat' || value === `bot-chat:${profile.toLowerCase()}`) return thisChat
  if (value === 'inbox') return inbox
  return { kind: 'elsewhere', raw: deliver }
}

/** What the gateway stores for this choice. */
export function deliveryValue(delivery: RoutineDelivery, profile: string): string {
  switch (delivery.kind) {
    case 'thisChat':
      return `bot-chat:${profile}`
    case 'pastRunsOnly':
      return 'local'
    case 'inbox':
      return 'inbox'
    case 'elsewhere':
      return delivery.raw
  }
}

export function sameDelivery(a: RoutineDelivery, b: RoutineDelivery): boolean {
  return a.kind === b.kind && (a.kind !== 'elsewhere' || a.raw === (b as { raw: string }).raw)
}

const andList = new Intl.ListFormat('en', { style: 'long', type: 'conjunction' })

/** "Telegram and Discord": the places a raw `deliver` names, for saying where output goes. */
export function deliveryPlaces(deliver: string, profile: string): string {
  const names = deliver.split(',').map((part) => {
    const token = part.trim()
    const delivery = deliveryOf(token, profile)
    if (delivery.kind === 'thisChat') return 'this chat'
    if (delivery.kind === 'pastRunsOnly') return 'past runs'
    if (delivery.kind === 'inbox') return 'the Inbox'
    const platform = token.split(':')[0] || token
    switch (platform.toLowerCase()) {
      case 'origin':
        return 'the chat it was set up from'
      case 'all':
        return 'every connected app'
      case 'bot-chat':
        return `${token.slice('bot-chat:'.length)}'s chat`
      default:
        return platform.charAt(0).toUpperCase() + platform.slice(1)
    }
  })
  return andList.format(names)
}

/**
 * The name without a leading `[bot:<profile>]` tag naming this Bot, which repeats what its own page
 * already says. A tag naming another Bot, or one that would leave nothing, stays.
 */
export function routineTitle(routine: Routine, profile: string): string {
  const tag = `[bot:${profile}]`
  if (!routine.name.toLowerCase().startsWith(tag.toLowerCase())) return routine.name
  const rest = routine.name.slice(tag.length).trim()
  return rest === '' ? routine.name : rest
}

/** Switched-on routines with a next run, soonest first: the profile's Next Up. */
export function soonestRoutines(routines: Routine[], count = 2): Routine[] {
  return routines
    .filter((routine) => routine.isOn && !routine.isFinished && routine.nextRun !== undefined)
    .sort((a, b) => (a.nextRun ?? Infinity) - (b.nextRun ?? Infinity))
    .slice(0, count)
}
