/** The message a link names (`chatLinks.ts`): what the link carries for it, and finding it again. */
import type { TranscriptItem } from '@/model/chat/transcriptItem'

/** Which message a link names: the gateway's row for it, or, for one that arrived live and has no row here yet, when it was said (ms). Item IDs start again each time a chat loads, so neither is one. */
export type MessageRef = { kind: 'row'; row: number } | { kind: 'time'; at: number }

/** How far apart this browser's time for a live message and the gateway's time for it after a reload can be, and still be the same message. */
export const timeSlackMs = 90_000

/** A message a link can name: what you, a Bot, a room member, a routine or a background task said; not tool lines or notices. */
export function isLinkable(item: TranscriptItem): boolean {
  return ['user', 'assistant', 'member', 'routine', 'background'].includes(item.content.kind)
}

/** `item`'s reference; `null` for what isn't a message, or has neither row nor time. */
export function messageRefOf(item: TranscriptItem): MessageRef | null {
  if (!isLinkable(item)) return null
  if (item.rowId !== null) return { kind: 'row', row: item.rowId }
  if (item.date !== null) return { kind: 'time', at: item.date }
  return null
}

/** The item `ref` names among `items`; `null` when that message isn't loaded here. */
export function messageRefItemId(ref: MessageRef, items: readonly TranscriptItem[]): number | null {
  if (ref.kind === 'row') {
    for (let index = items.length - 1; index >= 0; index--) if (items[index].rowId === ref.row) return items[index].id
    return null
  }
  let best: { id: number; gap: number } | null = null
  for (const item of items) {
    if (!isLinkable(item) || item.date === null) continue
    const gap = Math.abs(item.date - ref.at)
    if (gap <= timeSlackMs && (best === null || gap < best.gap)) best = { id: item.id, gap }
  }
  return best?.id ?? null
}

/** The query a link adds for its message. */
export function messageQuery(ref: MessageRef): string {
  return ref.kind === 'row' ? `row=${ref.row}` : `at=${(ref.at / 1000).toFixed(3)}`
}

/** The message a link's query names, if any. */
export function linkedMessage(search: string): MessageRef | null {
  const query = new URLSearchParams(search)
  const row = query.get('row')
  if (row !== null && /^\d+$/.test(row.trim())) return { kind: 'row', row: Number(row) }
  const at = Number(query.get('at'))
  if (query.get('at') !== null && Number.isFinite(at) && at > 0) return { kind: 'time', at: Math.round(at * 1000) }
  return null
}
