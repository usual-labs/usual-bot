/**
 * The times of replies Hermes stored again. A compaction of a chat it holds in memory writes the
 * messages it keeps as new rows: yours with the time they had, the Bot's replies and tool calls all
 * with the compaction's, a microsecond apart. Taken as they come, replies read hours ago are newer
 * than when you last looked.
 */
import type { HistoryMessage } from '@/model/chat/transcriptItem'

/** How near two times are when one write stored both, in seconds: thousands of rows, yet sooner than any model answers. */
const oneWrite = 0.02

/**
 * `messages` with those replies at the time of what they answer, the nearest one known. Only a
 * compaction gives replies on both sides of an earlier message of yours the same time: one reply
 * later than the message after it can be right, as when that message waited for it to end.
 */
export function withoutRewrittenTimes(messages: HistoryMessage[]): HistoryMessage[] {
  const compactions = compactionTimes(messages)
  if (compactions.length === 0) return messages
  const isKnown = ({ role, timestamp }: HistoryMessage) => timestamp !== undefined && (role === 'user' || !compactions.some((time) => Math.abs(time - timestamp) < oneWrite))
  let known = messages.find(isKnown)?.timestamp
  return messages.map((message) => {
    if (isKnown(message)) known = message.timestamp
    return message.timestamp === undefined || isKnown(message) ? message : { ...message, timestamp: known }
  })
}

function compactionTimes(messages: readonly HistoryMessage[]): number[] {
  const found: number[] = []
  /** The newest reply's time, and that of your message since it. */
  let replied: number | undefined
  let asked: number | undefined
  for (const { role, timestamp } of messages) {
    if (timestamp === undefined) continue
    if (role === 'user') {
      asked = timestamp
      continue
    }
    if (replied !== undefined && asked !== undefined && asked < timestamp && Math.abs(timestamp - replied) < oneWrite) found.push(timestamp)
    replied = timestamp
    asked = undefined
  }
  return found
}
