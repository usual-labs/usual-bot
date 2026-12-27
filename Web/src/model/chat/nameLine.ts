/**
 * Port of UsualUI/Thread/NameLine.swift, `WorkingRow.words` (Bubbles.swift) and the minutes of
 * `ReplyTimeWords` (ReplyTimeLine.swift): the line under a chat's name.
 *
 * One line fits, so the first that applies shows, in this order:
 * 1. the link's state ("Connecting…", "No network"), since a reply offline or reconnecting isn't moving;
 * 2. a running reply, "Working" or "Typing", which is what is happening now and has Stop in the box;
 * 3. in the Simple view, the commands the Bot left running, which Stop doesn't touch;
 * 4. at rest: "Online" for a Bot; a room says how many Bots it has on a wide page, and nothing on a phone.
 *
 * Stop for the background work is on the Bot's profile, which the name opens. The Advanced view
 * has its bar above the message box, so its name says nothing more.
 */
import type { LinkNote } from '@/gateway/linkStatus'
import type { Contact } from '@/model/contact'
import type { ThreadState } from '@/model/chat/threadState'

/** What a running reply shows, everywhere it shows. */
export interface ReplyWords {
  text: string
  /** When the reply began (ms), for how long it has gone; absent while its words come in, or unknown. */
  since?: number
}

export const typingWords = 'Typing'
export const workingWord = 'Working'

/**
 * "Typing" while the reply's words come in, else "Working" and since when. Two words, so nothing
 * the model, a tool or the gateway wrote reaches it: not the reasoning, a wait line, a tool's kind
 * or Hermes's mood. The Advanced view's steps say the rest.
 */
export function replyWords(state: Pick<ThreadState, 'draft'> & { replyClock?: ThreadState['replyClock'] }): ReplyWords {
  if (state.draft !== '') return { text: typingWords }
  const since = state.replyClock?.began
  return since === undefined ? { text: workingWord } : { text: workingWord, since }
}

export type NameLine =
  | { kind: 'link'; note: LinkNote }
  | { kind: 'reply'; words: string; since: number | null }
  /** Commands the Bot left running, the oldest since `since` (ms). */
  | { kind: 'background'; since: number }
  | { kind: 'idle'; words: string }

/** What the line says, or `null` for none. */
export function chooseNameLine(from: { link: LinkNote | null; reply: ReplyWords | null; workingSince: number | null; advanced: boolean; idle: string | null }): NameLine | null {
  if (from.link) return { kind: 'link', note: from.link }
  if (from.reply) return { kind: 'reply', words: from.reply.text, since: from.reply.since ?? null }
  if (from.workingSince !== null && !from.advanced) return { kind: 'background', since: from.workingSince }
  return from.idle === null ? null : { kind: 'idle', words: from.idle }
}

/** The line at rest. A Bot's is always there, so its name doesn't move as a reply starts or ends. */
export function idleWords(kind: Contact['kind'], members: number, phone: boolean): string | null {
  if (kind === 'agent') return 'Online'
  if (phone || members === 0) return null
  return members === 1 ? '1 Bot' : `${members} Bots`
}

/** What starts the line, in one slot, so the words start at the same place in every state. */
export type StatusMark = 'dot' | 'pulse' | 'spinner' | 'none'

export function markOf(line: NameLine, kind: Contact['kind']): StatusMark {
  switch (line.kind) {
    case 'link':
      return line.note === 'noNetwork' ? 'none' : 'spinner'
    case 'reply':
      return line.words === typingWords ? 'dot' : 'pulse'
    case 'background':
      return 'pulse'
    case 'idle':
      return kind === 'agent' ? 'dot' : 'none'
  }
}

/** A running reply's time in whole minutes: nothing for its first minute, then "1m", "59m", "1h", "1h 5m". */
export function elapsedMinutes(seconds: number): string | null {
  const { hours, minutes } = hoursAndMinutes(seconds)
  const parts = [hours > 0 ? `${hours}h` : '', minutes > 0 ? `${minutes}m` : ''].filter(Boolean)
  return parts.length === 0 ? null : parts.join(' ')
}

/** The same as a screen reader reads it: "12 minutes", "1 hour, 5 minutes". */
export function spokenMinutes(seconds: number): string | null {
  const { hours, minutes } = hoursAndMinutes(seconds)
  const count = (value: number, unit: string) => (value === 0 ? '' : `${value} ${unit}${value === 1 ? '' : 's'}`)
  const parts = [count(hours, 'hour'), count(minutes, 'minute')].filter(Boolean)
  return parts.length === 0 ? null : parts.join(', ')
}

function hoursAndMinutes(seconds: number): { hours: number; minutes: number } {
  const whole = Math.floor(Math.max(seconds, 0) / 60)
  return { hours: Math.floor(whole / 60), minutes: whole % 60 }
}

/** How long until a time that shows whole minutes since `since` next changes, in ms. */
export function untilNextMinute(since: number, now: number): number {
  const gone = Math.max(now - since, 0)
  return Math.floor(gone / 60_000) * 60_000 + 60_000 - gone
}

export const backgroundWords = 'Running in background'
/** The phone's pill falls back to this rather than show "Running in…". */
const shortBackgroundWords = 'In background'

/** What the line tries, longest first, keeping the first that fits whole; the last is cut at its end. */
export function nameLineOptions(line: NameLine, seconds: number | null, phone: boolean): string[] {
  if (line.kind === 'link') return []
  if (line.kind === 'idle') return [line.words]
  const time = seconds === null ? null : elapsedMinutes(seconds)
  const words = line.kind === 'reply' ? [line.words] : phone ? [backgroundWords, shortBackgroundWords] : [backgroundWords]
  return words.flatMap((phrase) => (time === null ? [phrase] : [`${phrase} · ${time}`, phrase]))
}

/** What a screen reader reads after the name. */
export function spokenNameLine(line: NameLine, seconds: number | null): string {
  const time = seconds === null ? null : spokenMinutes(seconds)
  const words = line.kind === 'background' ? 'Running in the background' : line.kind === 'reply' || line.kind === 'idle' ? line.words : ''
  return time === null || line.kind === 'idle' ? words : `${words}, ${time}`
}
