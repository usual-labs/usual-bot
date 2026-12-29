/**
 * How long a finished reply took and the steps it went through, as this page watched it run. Only a
 * turn seen from `message.start` to `message.complete` without missing an event gets one: a reply
 * joined halfway, or across a drop, would count only part of its steps. The gateway's `session.info`
 * says when a running turn began (`turn_started_at`), which the working line uses, but nothing says
 * how long a finished one or its steps took. A reloaded chat keeps the times it had, and the offline
 * copy keeps them.
 */
import type { GatewayEvent } from '@vendor/hermes/gateway-events'
import { field, num, str } from '@/gateway/json'
import { findReturnPoint, returnPointFor } from '@/model/chat/readState'
import { stepFailed } from '@/model/chat/toolSteps'
import { itemText, type TranscriptItem } from '@/model/chat/transcriptItem'

export interface ReplyStep {
  id: string
  /** A tool call: the tool's name and what it worked on. Absent: the model working out what to do next. */
  tool?: { name: string; context: string }
  /** A call's time is the gateway's own (`duration_s`); thinking runs from its first event to whatever followed. `null` when unknown. */
  seconds: number | null
  failed: boolean
}

export interface ReplyTime {
  steps: ReplyStep[]
  /** From the turn starting to it ending. */
  seconds: number
}

/** A reply quicker than this gets no line: it would sit under nearly every short answer. */
export const shortestReply = 30
/** Thinking shorter than this isn't a step of its own, and a step this quick shows no time. */
export const shortestStep = 1

/** The running turn's time so far, which becomes its reply's `ReplyTime` when it ends. Replaced, never changed. */
export interface ReplyClock {
  /** ms since 1970. */
  began: number
  steps: ReplyStep[]
  thinkingSince: number | null
  /** Events went by unseen, so the steps are incomplete. The working line still counts from `began`. */
  missedEvents: boolean
}

export function startClock(began: number, missedEvents = false): ReplyClock {
  return { began, steps: [], thinkingSince: null, missedEvents }
}

/** A start time the gateway sent as Unix seconds, when it's one this could be: a day back at most, and not ahead by more than a clock's drift. */
export function gatewayDate(value: unknown, now: number): number | null {
  const seconds = num(value)
  if (seconds === undefined) return null
  const date = seconds * 1000
  return date <= now + 60_000 && date > now - 86_400_000 ? date : null
}

function stopThinking(clock: ReplyClock, now: number): ReplyClock {
  if (clock.thinkingSince === null) return clock
  const seconds = (now - clock.thinkingSince) / 1000
  const steps = seconds >= shortestStep ? [...clock.steps, { id: `thinking-${clock.steps.length}`, seconds, failed: false }] : clock.steps
  return { ...clock, steps, thinkingSince: null }
}

/** Follows the running turn's steps, before the event is applied. A turn ending is `finishedReplyTime`'s. */
export function timedEvent(clock: ReplyClock | null, event: GatewayEvent, now: number, running: boolean, replaying: boolean): ReplyClock | null {
  const payload: unknown = event.payload
  const type: string = event.type
  if (type === 'message.start') {
    // A turn sent from here is running already; one started elsewhere starts afresh. Seen in a
    // catch-up, the start arrived late and the steps came all at once.
    return clock === null || !running ? startClock(now, replaying) : clock
  }
  if (clock === null) return null
  const text = str(field(payload, 'text'))
  switch (type) {
    case 'thinking.delta':
    case 'reasoning.delta':
      // Hermes clears its spinner with an empty one when the model call returns.
      if (type === 'thinking.delta' && !text) return stopThinking(clock, now)
      return clock.thinkingSince === null ? { ...clock, thinkingSince: now } : clock
    case 'message.delta':
      return text ? stopThinking(clock, now) : clock
    case 'message.interim':
      return stopThinking(clock, now)
    case 'tool.start': {
      const id = str(field(payload, 'tool_id'))
      if (id === undefined) return clock
      const stopped = stopThinking(clock, now)
      if (stopped.steps.some((step) => step.id === id)) return stopped
      const tool = { name: str(field(payload, 'name')) ?? 'tool', context: str(field(payload, 'context')) ?? '' }
      return { ...stopped, steps: [...stopped.steps, { id, tool, seconds: null, failed: false }] }
    }
    case 'tool.complete': {
      const id = str(field(payload, 'tool_id'))
      const index = id === undefined ? -1 : clock.steps.findLastIndex((step) => step.id === id)
      if (index < 0) return clock
      const step = { ...clock.steps[index], seconds: num(field(payload, 'duration_s')) ?? null, failed: stepFailed(field(payload, 'result')) }
      return { ...clock, steps: clock.steps.map((existing, at) => (at === index ? step : existing)) }
    }
    default:
      return clock
  }
}

/** The reply's time, when it's whole and long enough to mention. */
export function finishedReplyTime(clock: ReplyClock | null, now: number): ReplyTime | null {
  if (clock === null || clock.missedEvents) return null
  const time = { steps: stopThinking(clock, now).steps, seconds: (now - clock.began) / 1000 }
  return isWorthALine(time) ? time : null
}

/** Whether the chat says how long this reply took: one that did some work, and took a while. Asked again as it's drawn, since the offline copy holds times kept by an older rule. */
export function isWorthALine(time: ReplyTime): boolean {
  return time.seconds >= shortestReply && time.steps.some((step) => step.tool !== undefined)
}

/** Keeps only the times of replies still in `items`. */
export function keptReplyTimes(times: Record<number, ReplyTime>, items: readonly TranscriptItem[]): Record<number, ReplyTime> {
  const ids = new Set(items.map((item) => item.id))
  return Object.fromEntries(Object.entries(times).filter(([id]) => ids.has(Number(id))))
}

/** Carries finished replies' times over from the transcript this one replaces, finding each reply again by its words and time. */
export function carriedReplyTimes(earlier: { items: readonly TranscriptItem[]; replyTimes: Record<number, ReplyTime> }, items: readonly TranscriptItem[], times: Record<number, ReplyTime>): Record<number, ReplyTime> {
  const carried = { ...times }
  const readable = items.map((item) => ({ id: item.id, kind: item.content.kind, text: itemText(item.content), date: item.date }))
  for (const [id, time] of Object.entries(earlier.replyTimes)) {
    const item = earlier.items.find((each) => each.id === Number(id))
    const point = item ? returnPointFor({ id: item.id, kind: item.content.kind, text: itemText(item.content), date: item.date }) : null
    const found = point ? findReturnPoint(point, readable) : null
    if (typeof found === 'number' && carried[found] === undefined) carried[found] = time
  }
  return carried
}

// MARK: - Words

/** A time as the chat shows it: "46s", "1m 20s", "1h 5m". */
export function shownSeconds(seconds: number): string {
  return format(seconds, ['h', 'm', 's'])
}

/** A time as a screen reader reads it: "46 seconds", "1 minute, 20 seconds". */
export function spokenSeconds(seconds: number): string {
  return format(seconds, [' hour', ' minute', ' second'], true)
}

function format(value: number, units: string[], spoken = false): string {
  let whole = Math.floor(Math.max(value, 0))
  const parts = [Math.floor(whole / 3600), Math.floor((whole % 3600) / 60), whole % 60]
  whole = parts.findIndex((part) => part > 0)
  const start = whole < 0 ? 2 : whole
  const shown = parts
    .map((part, index) => ({ part, index }))
    .slice(start, start + 2)
    .filter(({ part, index }) => part > 0 || index === start)
    .map(({ part, index }) => `${part}${units[index]}${spoken && part !== 1 ? 's' : ''}`)
  return shown.join(spoken ? ', ' : ' ')
}

/** The folded line. `afterWork`: a background task or helpers finishing started the reply (`startedByWork`), which nobody asked for just then. */
export function replyTimeLine(time: ReplyTime, afterWork: boolean): string {
  return afterWork ? `After a background task · ${shownSeconds(time.seconds)}` : `Worked for ${shownSeconds(time.seconds)}`
}

export function spokenReplyTimeLine(time: ReplyTime, afterWork: boolean): string {
  return afterWork ? `After a background task, ${spokenSeconds(time.seconds)}` : `Worked for ${spokenSeconds(time.seconds)}`
}

/** A step's time, when it's long enough to matter. */
export function stepTime(step: ReplyStep): string | null {
  return step.seconds === null || step.seconds < shortestStep ? null : shownSeconds(step.seconds)
}

// MARK: - A transcript's clock (`ThreadState`'s, kept here to keep that file small)

interface Clocked {
  isRunning: boolean
  replyClock: ReplyClock | null
  replayingEvents: boolean
}

/** Events from now until `endReplay` arrive late, in a batch: a turn they start gets no line. `missed`: some went by unseen, so a turn already timed gets none either. */
export function beginReplay(state: Clocked, missed: boolean) {
  state.replayingEvents = true
  if (missed && state.replyClock) state.replyClock = { ...state.replyClock, missedEvents: true }
}

export function endReplay(state: Clocked) {
  state.replayingEvents = false
}

/** The gateway's `session.info`: a running turn whose start this page didn't see counts from `turn_started_at` on the working line. Its steps weren't seen, so it gets no finished line. */
export function adoptTurnStart(state: Clocked, info: unknown, now = Date.now()) {
  if (!state.isRunning || state.replyClock?.missedEvents === false) return
  const began = gatewayDate(field(info, 'turn_started_at'), now)
  if (began === null || began === state.replyClock?.began) return
  state.replyClock = startClock(began, true)
}
