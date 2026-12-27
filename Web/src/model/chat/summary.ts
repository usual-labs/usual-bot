/**
 * Port of HermesKit/Chat/SidebarSummary.swift's `init(_:forABot:)`, and `RoomThread.readable` from
 * Rooms/RoomThread.swift: what the sidebar shows of a chat, worked out from its transcript.
 */
import { plainMessage } from '@/model/chat/attachment'
import { exchangeSummary, lastExchange } from '@/model/chat/botTalk'
import type { SidebarSummary } from '@/model/chat/sidebarSummary'
import type { ThreadState } from '@/model/chat/threadState'
import { parseWidgetDirective, widgetSentWords } from '@/model/chat/widgetDirective'
import { computerAskIn } from '@/model/screen/computerAsk'

/** A message as one line for a preview: its words, or what it sent when it has none. */
export function readable(text: string): string {
  const plain = plainMessage(text)
  if (plain !== '') return plain
  const widget = text.split(/\r?\n/).some((line) => parseWidgetDirective(line) !== null)
  return widget ? widgetSentWords : 'Sent a file'
}

/** `forABot`: the newest turn answers another Bot, so the line is about that exchange. */
export function summarizeState(state: ThreadState, forABot: boolean): SidebarSummary {
  const items = state.items
  const helpersRunning = state.live.helpers.filter((helper) => helper.status === 'running').length
  const summary: SidebarSummary = {
    line: null,
    isExchange: false,
    isRunning: state.isRunning,
    helperRunning: helpersRunning > 0,
    helpersRunning,
    hiddenPreviews: state.hiddenPreviews,
    computerAsk: computerAskIn(items, state.isRunning)
  }
  const exchange = forABot ? lastExchange(items) : null
  if (exchange) {
    const dated = items.slice(exchange.start, exchange.end).filter((item) => item.date !== null)
    return { ...summary, isExchange: true, line: { text: exchangeSummary(exchange, state.isRunning), date: dated[dated.length - 1]?.date ?? null } }
  }
  for (let index = items.length - 1; index >= 0; index--) {
    const content = items[index].content
    if (content.kind !== 'user' && content.kind !== 'assistant') continue
    const date = items[index].date
    return { ...summary, line: date === null ? null : { text: readable(content.text), date } }
  }
  return summary
}
