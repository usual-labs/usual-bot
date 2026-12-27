/**
 * Port of HermesKit/Chat/Transcript.swift's repairs of a reply a reconnect cut short
 * (`lastStretch`, `takesCompletion`, `keepReplySoFar`): the start of a running reply stays on
 * screen, and the end of the turn puts right what a gap left out.
 */
import type { Content, TranscriptItem } from '@/model/chat/transcriptItem'

/** An overlap shorter than this could be a coincidence. */
const sureOverlap = 12

/**
 * The last stretch of a finished turn: Hermes's `text` when what streamed is a proper ending of it
 * and no earlier sealed reply of this turn is inside it; otherwise what streamed.
 */
export function lastStretch(streamed: string, text: string, turn: readonly TranscriptItem[]): string {
  const ending = streamed.trimEnd()
  const whole = text.trimEnd()
  return whole.length > ending.length && whole.endsWith(ending) && !repeatsEarlier(text, turn) ? text : streamed
}

/**
 * Whether a completion with nothing streaming should add its text: a turn with no reply yet, or a
 * finished turn whose last stretch isn't on screen and doesn't repeat a line sealed earlier.
 */
export function takesCompletion(text: string, status: string, turn: readonly TranscriptItem[]): boolean {
  const replies = turn.map((item) => item.content).filter(isReply)
  if (replies.length === 0) return true
  return status === 'complete' && !replies.some((reply) => reply.text === text) && !repeatsEarlier(text, turn)
}

/**
 * After a full load, the draft held (`held`) joined with the reply so far the gateway sent
 * (`replayed`), only when they overlap. The gateway's copy runs to the present, so it's inside the
 * held one only when it's that one's ending: then the held draft stays. Starting inside it or at
 * its end, it adds what's new. With no sure overlap it stands alone: a gap can't be bridged, and
 * the turn's end repairs a tail.
 */
export function joinedReply(held: string, replayed: string): string {
  if (held === '' || replayed === '') return replayed
  if (replayed.length >= sureOverlap && held.trimEnd().endsWith(replayed.trimEnd())) return held
  const shared = overlap(held, replayed)
  return shared >= sureOverlap || (shared === held.length && replayed.startsWith(held)) ? held + replayed.slice(shared) : replayed
}

/** The longest ending of `held` that `replayed` starts with. */
function overlap(held: string, replayed: string): number {
  for (let count = Math.min(held.length, replayed.length); count > 0; count--) if (held.endsWith(replayed.slice(0, count))) return count
  return 0
}

function repeatsEarlier(text: string, turn: readonly TranscriptItem[]): boolean {
  return turn.some((item) => isReply(item.content) && item.content.text.trim() !== '' && text.includes(item.content.text.trim()))
}

function isReply(content: Content): content is Extract<Content, { kind: 'assistant' }> {
  return content.kind === 'assistant'
}
