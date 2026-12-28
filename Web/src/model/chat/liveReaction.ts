/**
 * Port of `receiveReaction`, `newestIndex(of:)`, `reactionRole` and `isUserRow` in
 * HermesKit/Chat/Transcript.swift: the Bot reacting live (`message.reaction`).
 */
import { field, int, str } from '@/gateway/json'
import { goalStep } from '@/model/chat/gatewayTurn'
import { reactionList, type TranscriptItem } from '@/model/chat/transcriptItem'

/** The role a reaction names an item by, for the kinds that take one. */
function reactionRole(item: TranscriptItem): 'user' | 'assistant' | null {
  const kind = item.content.kind
  return kind === 'user' || kind === 'assistant' ? kind : null
}

/**
 * Whether Hermes stores this as a `user` row: your message, and the turns and notes it writes itself
 * (a routine's or process's result, another Bot's message, a goal's step, a card). "The newest user
 * message" on the gateway means the newest of these.
 */
function isUserRow(item: TranscriptItem): boolean {
  switch (item.content.kind) {
    case 'user':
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
 * list. A message that arrived live has no row yet, so one without a row takes the event's only when
 * that's certain: it's the newest of its role, and the only one without a row. A wrong row would aim
 * Edit and later reactions at another message. Anything else waits for the chat's next load. `null`
 * when nothing changes.
 */
export function withLiveReaction(items: readonly TranscriptItem[], payload: unknown): TranscriptItem[] | null {
  const rowId = int(field(payload, 'row_id'))
  if (rowId === undefined) return null
  const reactions = reactionList(field(payload, 'reactions'))
  const known = withRowReaction(items, payload)
  if (known) return known
  const replace = (index: number, item: TranscriptItem) => items.map((existing, at) => (at === index ? item : existing))
  const role = str(field(payload, 'role')) === 'assistant' ? 'assistant' : 'user'
  const index = newestIndex(items, role)
  if (index === null || items[index].rowId !== null) return null
  if (items.filter((item) => reactionRole(item) === role && item.rowId === null).length !== 1) return null
  return replace(index, { ...items[index], reactions, rowId })
}
