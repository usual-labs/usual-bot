/**
 * Port of HermesKit/Stores/Demo+Finding.swift: three pins in Scribe's long chat, so the pinned bar
 * shows (your first message and two replies from further on), and one of your messages there
 * replying to a reply before it, quoted as a reply is sent, so clicking the quote has somewhere to
 * go. Pins are kept in memory, as the demo's drafts are.
 */
import { registerDemo, registerDemoHistory } from '@/demo/registry'
import { plainMessage } from '@/model/chat/attachment'
import { chatKeeps } from '@/model/chat/chatKeeps'
import { pinOf } from '@/model/chat/pinnedMessage'
import type { HistoryMessage, TranscriptItem } from '@/model/chat/transcriptItem'
import type { GatewayModel } from '@/model/gateway/GatewayModel'

/** `history` with one of your messages replying to a Bot's reply from before it. */
export function quoting(history: HistoryMessage[], author: string): HistoryMessage[] {
  const replies = history.flatMap((row, index) => (row.role === 'assistant' && (row.text?.length ?? 0) > 120 ? [index] : []))
  if (replies.length <= 2) return history
  const quoted = replies[Math.floor(replies.length / 2)]
  const reply = history[quoted].text
  const answer = history.findIndex((row, index) => index > quoted && row.role === 'user' && row.text !== undefined)
  if (!reply || answer < 0) return history
  const plain = plainMessage(reply)
  const excerpt = plain.length > 120 ? `${plain.slice(0, 120)}…` : plain
  const result = [...history]
  result[answer] = { ...history[answer], text: `> ${author}: ${excerpt}\n\n${history[answer].text}` }
  return result
}

/** Pins three of Scribe's messages once its long chat has loaded; `false` while it hasn't. */
function addDemoPins(model: GatewayModel, items: readonly TranscriptItem[]): boolean {
  const keeps = chatKeeps(model)
  if (keeps.pins('scribe').length) return true
  const yours = items.filter((item) => item.content.kind === 'user')
  const replies = items.filter((item) => item.content.kind === 'assistant' && item.content.text.length > 120)
  const first = yours[0]
  if (!first || replies.length <= 3) return false
  const pins = [pinOf(first, 'You'), pinOf(replies[Math.floor(replies.length / 3)], 'Scribe'), pinOf(replies[Math.floor((replies.length * 2) / 3)], 'Scribe')]
  keeps.setPins(
    'scribe',
    pins.flatMap((pin) => pin ?? [])
  )
  return true
}

registerDemoHistory((chat, history) => (chat === 'scribe' ? quoting(history, 'Scribe') : history))

registerDemo((model, { scene }) => {
  if (scene !== 'work') return
  const scribe = model.thread('scribe')
  if (addDemoPins(model, scribe.state.items)) return
  const stop = scribe.subscribe(() => {
    if (addDemoPins(model, scribe.state.items)) stop()
  })
})
