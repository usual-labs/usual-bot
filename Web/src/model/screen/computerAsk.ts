/**
 * Port of HermesKit/Screen/ComputerAsk.swift: a reply that asks you to do a step on the Bot's
 * computer: sign in, a code, a CAPTCHA, a payment.
 *
 * Hermes has no event for this. Its Bot Screen guide says a Bot that reaches such a step "says so in
 * its reply and ends its turn", and nothing on the gateway waits. So this is read from the chat: the
 * newest turn has ended, used the screen (`computer_use` or a browser tool), and its reply has a
 * sentence about one of those steps that asks you for it. English only; a miss shows no card, and a
 * wrong card has Skip.
 */
import { plainMarkdown } from '@/model/chat/agentAlert'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import { splitSentences } from '@/model/voice/spokenReply'

export interface ComputerAsk {
  /** Stable for one reply while the page is open, so a skipped card stays skipped. Made from the words alone: a reply's date and row change when the chat attaches again. */
  id: string
  /** The reply's sentence that asks, in the Bot's words. */
  why: string
}

export function usesScreen(tool: string): boolean {
  return tool === 'computer_use' || tool.startsWith('browser')
}

/** Words, whole, for a step a person has to do on the Bot's screen. */
const cues = /\b(log ?in(to)?|sign[ -]?in|2fa|two[ -]factor|verification code|one-time code|captcha|payment|checkout|take over|hand (it )?back)\b/i

/** And that the sentence asks you for it, rather than reports it. */
const asking =
  /\?|\bplease\b|\b(can|could|would|will) you\b|\byou(['’]ll| will)? (need|have) to\b|\byou must\b|\b(wants|needs|need|for) you( to)?\b|\byour turn\b|^(take over|sign in|log in|enter|complete|solve|approve|confirm)\b/i

/** Whether `sentence` asks you to do one of those steps. */
export function asks(sentence: string): boolean {
  return cues.test(sentence) && asking.test(sentence)
}

/** The first sentence of `text` that asks for one of those steps, shortened to fit a card. */
export function askingSentence(text: string): string | null {
  // Not `Intl.Segmenter` itself: the iPhone's engine has none (`splitSentences` copes).
  for (const sentence of splitSentences(text)) {
    if (!asks(sentence)) continue
    const scalars = [...sentence]
    return scalars.length > 240 ? scalars.slice(0, 239).join('') + '…' : sentence
  }
  return null
}

/** Something that starts a turn: your message, or one the Bot was sent. */
const startsAskTurn = (item: TranscriptItem) => ['user', 'botMessage', 'botAnswer', 'routine', 'background'].includes(item.content.kind)

/** The ask in a finished chat's newest reply, if it makes one. */
export function computerAskIn(items: readonly TranscriptItem[], running: boolean): ComputerAsk | null {
  if (running) return null
  // The newest reply, with nothing after it but its turn's progress.
  const reply = items.findLastIndex((item) => item.content.kind !== 'progress')
  const content = items[reply]?.content
  if (content?.kind !== 'assistant') return null
  let usedScreen = false
  let prompt = ''
  for (let index = reply - 1; index >= 0; index--) {
    const item = items[index]
    if (item.content.kind === 'activity') {
      if (item.content.steps.some((step) => usesScreen(step.name))) usedScreen = true
      continue
    }
    if (startsAskTurn(item)) {
      if (item.content.kind === 'user') prompt = item.content.text
      break
    }
  }
  const why = usedScreen ? askingSentence(plainMarkdown(content.text)) : null
  return why === null ? null : { id: `${prompt}\n${why}`, why }
}
