/** What the sidebar shows of a chat, worked out from its transcript. */
import { promptWords } from '@/model/artifacts/words'
import { plainMessage } from '@/model/chat/attachment'
import { exchangeSummary, lastExchange } from '@/model/chat/botTalk'
import type { SidebarSummary } from '@/model/chat/sidebarSummary'
import type { ThreadState } from '@/model/chat/threadState'
import { drawnLineWords } from '@/model/chat/drawnLine'
import { computerAskIn } from '@/model/screen/computerAsk'

/** A message as one line for a preview: its words, or what it sent when it has none. */
export function readable(text: string): string {
  const plain = plainMessage(text)
  if (plain !== '') return plain
  for (const line of text.split(/\r?\n/)) {
    const drawn = drawnLineWords(line)
    if (drawn !== null) return drawn
  }
  return 'Sent a file'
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
    if (content.kind !== 'user' && content.kind !== 'assistant' && content.kind !== 'pagePrompt') continue
    const date = items[index].date
    // As the gateway's preview of the same row says it (`pagePromptPreview`).
    const text = content.kind === 'pagePrompt' ? promptWords.from(content.name) : readable(content.text)
    return { ...summary, line: date === null ? null : { text, date } }
  }
  return summary
}
