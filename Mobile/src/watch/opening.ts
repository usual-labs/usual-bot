import { stopwatch, watch } from '@/model/watch/watch'

let tapped: { chat: string; ms: () => number } | null = null

/** A chat was tapped: from here until its messages are drawn is what opening it feels like. */
export function noteOpening(chat: string) {
  tapped = { chat, ms: stopwatch() }
}

/** Its messages are drawn. `rows` says how long a chat that was. */
export function noteShown(chat: string, rows: number, listMs: number) {
  if (tapped?.chat !== chat) return
  watch('chat.shown', { chat, rows, ms: tapped.ms(), list_ms: Math.round(listMs) })
  tapped = null
}
