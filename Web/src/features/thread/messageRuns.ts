/**
 * Messages in a row from one side, which sit close together and share a corner where their bubbles meet. Both apps
 * ask this. Anything between two bubbles parts them: a table, a picture or a card, a date, the NEW line, or a while
 * without a word.
 */
import type { BotExchange } from '@/model/chat/botTalk'
import { shownArtifacts } from '@/model/artifacts/artifactDirective'
import { splitAttachments } from '@/model/chat/attachment'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import { isVoiceNote } from '@/model/chat/voiceNote'
import { quietGap, sameDay } from '@/features/thread/dateLabels'
import { messageBlocks, namedFiles } from '@/features/thread/markdownBlocks'
import { xPostsIn } from '@/features/thread/replyLinks'
import { isHidden } from '@/features/thread/transcriptRows'

/** As long as Telegram's: a message this much later starts a run of its own. */
export const runGap = 15 * 60_000

/** Whether a message joins the one shown over it, and the one under it. */
export interface Joined {
  above: boolean
  below: boolean
}

export const apart: Joined = { above: false, below: false }

export interface RunsAsked {
  kept: ReadonlySet<number>
  /** Folded into a line each, so what's in them is no bubble. */
  exchanges: readonly BotExchange[]
  /** Settings › Labs. With bubbles off only replies join, until a date or a card, as there are no bubbles to part. */
  inBubbles: boolean
  /** The message the NEW line is over. */
  newLine: number | null
  /** How many items the cards waiting on you come after. */
  cardsAt: number
  /** Whether a line is drawn under the message, such as how long the reply took. */
  hasLineUnder: (item: TranscriptItem, index: number) => boolean
}

/** The messages that join another, by item ID. */
export function messageRuns(items: readonly TranscriptItem[], { kept, exchanges, inBubbles, newLine, cardsAt, hasLineUnder }: RunsAsked): ReadonlyMap<number, Joined> {
  const runs = new Map<number, Joined>()
  const gap = inBubbles ? runGap : quietGap
  let before: { item: TranscriptItem; index: number } | null = null
  /** The last date there was, as some items have none. */
  let last: number | null = null
  let folded = 0
  items.forEach((item, index) => {
    if (item.content.kind !== 'artifact' && isHidden(item, kept)) return
    const isLate = item.date !== null && last !== null && (item.date - last >= gap || !sameDay(new Date(last), new Date(item.date)))
    last = item.date ?? last
    while (folded < exchanges.length && exchanges[folded]!.end <= index) folded += 1
    if (folded < exchanges.length && exchanges[folded]!.start <= index) {
      before = null
      return
    }
    const above = before
    before = { item, index }
    if (!above || isLate || above.item.content.kind !== item.content.kind) return
    if (inBubbles) {
      const isCut = item.id === newLine || (above.index < cardsAt && cardsAt <= index) || above.item.reactions.length > 0 || hasLineUnder(above.item, above.index)
      if (isCut || !endsInBubble(above.item) || !startsInBubble(item)) return
    } else if (item.content.kind !== 'assistant') return
    runs.set(above.item.id, { above: runs.get(above.item.id)?.above ?? false, below: true })
    runs.set(item.id, { above: true, below: false })
  })
  return runs
}

/** Whether the first thing a message shows is words in a bubble. */
function startsInBubble({ content }: TranscriptItem): boolean {
  // What you attach is over your words.
  if (content.kind === 'user') return splitAttachments(content.text).attachments.length === 0
  if (content.kind !== 'assistant') return false
  const first = messageBlocks(content.text).find(({ kind }) => kind !== 'artifact')
  return first?.kind === 'markdown' && !startsWithTable(first.text)
}

/** And the last. */
function endsInBubble({ content }: TranscriptItem): boolean {
  if (content.kind === 'user') {
    const { text, attachments } = splitAttachments(content.text)
    // A voice note's words are with the note.
    return text.trim() !== '' && !attachments.some(({ path }) => isVoiceNote(path))
  }
  if (content.kind !== 'assistant') return false
  // The cards of artifacts and posts it names are under it, and so are the files.
  if (shownArtifacts(content.text).length > 0 || xPostsIn(content.text).length > 0) return false
  const last = messageBlocks(content.text).at(-1)
  return last?.kind === 'markdown' && !endsWithTable(last.text) && namedFiles(last.text).length === 0
}

/** The line under a table's header. */
const tableRule = /^ {0,3}(?=.*\|)\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/

const startsWithTable = (markdown: string) => tableRule.test(markdown.trim().split('\n')[1] ?? '')

/** A table goes on until an empty line, so it's last when its rule is in the last stretch of lines. */
function endsWithTable(markdown: string): boolean {
  const lines = markdown.trim().split('\n')
  if (/^\s*(```|~~~)/.test(lines.at(-1)!)) return false
  return lines.slice(lines.findLastIndex((line) => line.trim() === '') + 1).some((line, index) => index > 0 && tableRule.test(line))
}
