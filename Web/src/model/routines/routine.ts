/** Port of HermesKit/Routines/Routine.swift. */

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
  const failed = ['error', 'failed'].includes(str(job.last_status) ?? '') || state === 'error'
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
    lastError: failed ? nonBlank(job.last_error) : undefined,
    worksWithoutPrompt: hasSkills || nonBlank(job.script) !== undefined,
    deliveryError: nonBlank(job.last_delivery_error)
  })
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
  /** Somewhere Usual Bot doesn't set up itself, like Telegram, kept as the gateway has it. */
  | { kind: 'elsewhere'; raw: string }

export const thisChat: RoutineDelivery = { kind: 'thisChat' }
export const pastRunsOnly: RoutineDelivery = { kind: 'pastRunsOnly' }

export function deliveryOf(deliver: string, profile: string): RoutineDelivery {
  const value = deliver.trim().toLowerCase()
  if (value === '' || value === 'local') return pastRunsOnly
  if (value === 'bot-chat' || value === `bot-chat:${profile.toLowerCase()}`) return thisChat
  return { kind: 'elsewhere', raw: deliver }
}

/** What the gateway stores for this choice. */
export function deliveryValue(delivery: RoutineDelivery, profile: string): string {
  switch (delivery.kind) {
    case 'thisChat':
      return `bot-chat:${profile}`
    case 'pastRunsOnly':
      return 'local'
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

/** What the New Routine and Edit forms hold. */
export interface RoutineDraft {
  name: string
  /** What to do each time. */
  prompt: string
  /** When, as text the gateway parses: "every day at 9am", "0 9 * * 1-5", "every 2h". */
  schedule: string
  delivery: RoutineDelivery
}

export function emptyDraft(): RoutineDraft {
  return { name: '', prompt: '', schedule: '', delivery: thisChat }
}

/** A form filled with `routine` as it is. */
export function draftFrom(routine: Routine, profile: string): RoutineDraft {
  return { name: routine.name, prompt: routine.prompt, schedule: routine.scheduleText, delivery: deliveryOf(routine.deliver, profile) }
}

/** Something to do and a time to do it. An existing routine that runs a script or skills may have no prompt. */
export function draftIsComplete(draft: RoutineDraft, editing?: Routine | null): boolean {
  if (draft.schedule.trim() === '') return false
  return draft.prompt.trim() !== '' || editing?.worksWithoutPrompt === true
}

/** The body for `POST /api/cron/jobs`. A blank name lets the gateway name it from the prompt. */
export function createBody(draft: RoutineDraft, profile: string): Record<string, string> {
  return { name: draft.name.trim(), prompt: draft.prompt.trim(), schedule: draft.schedule.trim(), deliver: deliveryValue(draft.delivery, profile) }
}

/**
 * The `updates` for `PUT /api/cron/jobs/{id}`: only what changed, so an unchanged schedule keeps its
 * next run and other settings the form doesn't show stay as they are.
 */
export function draftUpdates(draft: RoutineDraft, routine: Routine, profile: string): Record<string, string> {
  const updates: Record<string, string> = {}
  if (draft.name.trim() !== '' && draft.name.trim() !== routine.name) updates.name = draft.name.trim()
  if (draft.prompt.trim() !== routine.prompt.trim()) updates.prompt = draft.prompt.trim()
  if (draft.schedule.trim() !== routine.scheduleText.trim()) updates.schedule = draft.schedule.trim()
  if (!sameDelivery(draft.delivery, deliveryOf(routine.deliver, profile))) updates.deliver = deliveryValue(draft.delivery, profile)
  return updates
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
