/** The Bot reacting live (`message.reaction`). */
import { field, int, str } from '@/gateway/json'
import { goalStep } from '@/model/chat/gatewayTurn'
import { reactionList, type TranscriptItem } from '@/model/chat/transcriptItem'

/** The role a reaction names an item by, for the kinds that take one. */
function reactionRole(item: TranscriptItem): 'user' | 'assistant' | null {
  const kind = item.content.kind
  return kind === 'user' || kind === 'assistant' ? kind : null
}

/**
 * Whether Hermes stores this as a `user` row: your message, what an artifact's page sent, and the turns
 * and notes it writes itself (a routine's or process's result, another Bot's message, a goal's step, a
 * card). "The newest user message" on the gateway means the newest of these.
 */
function isUserRow(item: TranscriptItem): boolean {
  switch (item.content.kind) {
    case 'user':
    case 'pagePrompt':
    case 'routine':
    case 'botMessage':
    case 'botAnswer':
    case 'result':
    case 'pluginCard':
      return true
    case 'notice':
      return item.content.text === goalStep
    default:
      return false
  }
}

/**
 * The message the gateway means by the newest of `role`, when it's one that takes a reaction. `null`
 * when the gateway's newest row of that role is something else, such as a card after your message.
 */
function newestIndex(items: readonly TranscriptItem[], role: 'user' | 'assistant'): number | null {
  const index = role === 'user' ? items.findLastIndex(isUserRow) : items.findLastIndex((item) => reactionRole(item) === role)
  return index >= 0 && reactionRole(items[index]) === role ? index : null
}

/** `items` with the reaction on the message whose row it names; `null` when none of them is it. */
export function withRowReaction(items: readonly TranscriptItem[], payload: unknown): TranscriptItem[] | null {
  const rowId = int(field(payload, 'row_id'))
  if (rowId === undefined || !items.some((item) => item.rowId === rowId)) return null
  const reactions = reactionList(field(payload, 'reactions'))
  return items.map((item) => (item.rowId === rowId ? { ...item, reactions } : item))
}

/**
 * `items` after the Bot reacted, or took its reaction back: the event carries the message's whole
 * list. A message that arrived live has no row until its turn ends (`withStoredRows`), so one without
 * a row takes the event's only when that's certain: it's the newest of its role, and the only one the
 * row could be. A wrong row would aim Edit and later reactions at another message. `null` when the
 * message isn't known yet.
 */
export function withLiveReaction(items: readonly TranscriptItem[], payload: unknown): TranscriptItem[] | null {
  const rowId = int(field(payload, 'row_id'))
  if (rowId === undefined) return null
  const reactions = reactionList(field(payload, 'reactions'))
  const known = withRowReaction(items, payload)
  if (known) return known
  const role = str(field(payload, 'role')) === 'assistant' ? 'assistant' : 'user'
  const index = newestIndex(items, role)
  if (index === null || items[index].rowId !== null) return null
  // Rows only grow: an older one than a row shown here isn't the newest message's, and what's above
  // the last row shown, such as a command that never got one, is older than this.
  if (items.some((item) => item.rowId !== null && item.rowId > rowId)) return null
  const since = items.slice(items.findLastIndex((item) => item.rowId !== null) + 1)
  if (since.filter((item) => reactionRole(item) === role).length !== 1) return null
  return items.map((item, at) => (at === index ? { ...item, reactions, rowId } : item))
}

/**
 * `items` with the rows Hermes stored your messages of a finished turn in (`message.complete`'s
 * `persisted_turn`): the one that began it, right before item `start`, then what you added while it
 * ran. `null` when nothing changes.
 */
export function withStoredRows(items: readonly TranscriptItem[], start: number, payload: unknown): TranscriptItem[] | null {
  const turn = field(payload, 'persisted_turn')
  const stored = field(turn, 'user_row_ids')
  const rows = Array.isArray(stored) ? stored.map(int) : []
  // A turn begun by a prompt no chat shows (a widget's) leaves that prompt out of the list.
  if (rows.length === 0 || rows.includes(undefined) || rows[0] !== int(field(turn, 'user_row_id'))) return null
  const prompt = items.slice(0, start).findLastIndex(isUserRow)
  if (prompt < 0 || items.slice(prompt, start).some((item) => item.content.kind === 'assistant')) return null
  const shown = items.flatMap((item, at) => (at >= prompt && isUserRow(item) ? [at] : []))
  // One shown that Hermes has no row for (an answer to its question), or the reverse, leaves only the first certain.
  const pairs = new Map((shown.length === rows.length ? shown : [prompt]).map((at, order) => [at, rows[order] as number]))
  if ([...pairs].some(([at, row]) => reactionRole(items[at]) !== 'user' || (items[at].rowId !== null && items[at].rowId !== row))) return null
  if ([...pairs.keys()].every((at) => items[at].rowId !== null)) return null
  return items.map((item, at) => (pairs.has(at) ? { ...item, rowId: pairs.get(at)! } : item))
}
