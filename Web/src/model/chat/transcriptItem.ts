/**
 * `TranscriptItem`, `Reaction`, `ToolStep`, `HistoryMessage` and `InflightTurn`. `ThreadState`, which
 * builds them, is in threadState.ts.
 *
 * Plain data only, so the offline copy can keep them as they are. Dates are ms since 1970.
 */
import { field, int, num, rows, str } from '@/gateway/json'
import type { ArtifactIcon } from '@/model/artifacts/artifact'
import type { AnsweredApproval } from '@/model/chat/answeredApproval'
import type { BotAnswer, BotAsk } from '@/model/chat/botTalk'
import { stripInjectedContext } from '@/model/chat/injectedContext'
import type { Helper, Todo } from '@/model/chat/liveActivity'
import { withoutRewrittenTimes } from '@/model/chat/rewrittenTimes'

/** What one transcript item shows. `kind` says which. */
export type Content =
  | { kind: 'user'; text: string }
  | { kind: 'assistant'; text: string }
  /** A reply in a room from the member with this room member ID. */
  | { kind: 'member'; id: string; text: string }
  /** Consecutive tool calls, shown as one collapsible line. */
  | { kind: 'activity'; steps: ToolStep[] }
  /**
   * A centred system line, e.g. "Stopped" or an error, which `noticeWords` keeps short. `detail`: what's
   * behind its Show More, when that came apart. `fades`: it leaves this long (ms) after you see it.
   */
  | { kind: 'notice'; text: string; detail?: string; fades?: number }
  /** A notice as offline copies from when the app had two views hold it. New ones are a `notice`. */
  | { kind: 'viewNotice'; simple: string }
  /** What a background task (`/bg`) came back with: the task you gave and the Bot's answer. */
  | { kind: 'background'; task: string; result: string }
  /** What a Hermes command printed, laid out for a terminal (tables, aligned columns). */
  | { kind: 'output'; text: string }
  /** Work Hermes finished on its own, such as a background process: a title, and what it reported. */
  | { kind: 'result'; title: string; detail: string }
  /** A routine's output delivered into its Bot Chat, shown in full. `output` can be empty. */
  | { kind: 'routine'; name: string; output: string }
  /** Another Bot's message, which started a turn here. `from` is its name; a note wants no reply. */
  | { kind: 'botMessage'; from: string; text: string; isNote: boolean }
  /** A message this chat's Bot sent other Bots. */
  | { kind: 'botAsk'; ask: BotAsk }
  /** What came back from them, which starts a turn here. */
  | { kind: 'botAnswer'; answers: BotAnswer[] }
  /** What an artifact's page sent the Bot when you pressed something in it, which started a turn (`pagePrompt.ts`): the page's words, not yours. `name`: what it was called then. */
  | { kind: 'pagePrompt'; name: string; text: string }
  /** An artifact the turn made or changed, as its card under the reply (`madeArtifacts.ts`). Named as the turn named it: the card shows what it's called now. */
  | { kind: 'artifact'; id: string; name: string; icon: ArtifactIcon }
  /** A finished turn's to-do list and the helpers it used, kept where they were shown while it ran. */
  | { kind: 'progress'; todos: Todo[]; helpers: Helper[] }
  /** A card a plugin posted (`pluginCard.ts`): nobody's message, and no turn of the Bot's. `plugin` is its id, empty when Hermes didn't say. */
  | { kind: 'pluginCard'; plugin: string; text: string }
  /** Approvals you answered in a turn, folded into one line (`answeredApproval.ts`). */
  | { kind: 'approvals'; answers: AnsweredApproval[] }
  /** A voice call in this chat that came up, and how long it was: drawn by the app and kept only here and in the offline copy. The gateway never hears of it. */
  | { kind: 'voiceCall'; seconds: number }

export type ContentKind = Content['kind']

/** One thing shown in a chat, in order. */
export interface TranscriptItem {
  /** Counts from the start of each copy of the transcript (`ChatThread.transcriptLoad`). */
  id: number
  content: Content
  /** The message's row in the gateway's store, which reactions address. Messages that arrived live have none until the chat reloads. */
  rowId: number | null
  /** Emoji reactions, one per author at most. */
  reactions: Reaction[]
  /** When it was said: the gateway's time for history, the time it arrived for the rest. `null` when the gateway didn't say. */
  date: number | null
}

/** Whether `item` is a reply of the Bot's. */
export function isReply(item: TranscriptItem): boolean {
  return item.content.kind === 'assistant'
}

/** Whether `item` is something from your side that the Bot answers: your message, or what an artifact's page sent when you pressed something in it. */
export function isPrompt(item: TranscriptItem): boolean {
  return item.content.kind === 'user' || item.content.kind === 'pagePrompt'
}

/** The words of an item that has them, for search, copy and read state. */
export function itemText(content: Content): string | undefined {
  switch (content.kind) {
    case 'user':
    case 'assistant':
    case 'notice':
    case 'output':
      return content.text
    case 'member':
      return content.text
    case 'background':
      return content.result
    case 'routine':
      return content.output
    case 'result':
      return content.detail
    case 'botMessage':
      return content.text
    case 'pluginCard':
    case 'pagePrompt':
      return content.text
    default:
      return undefined
  }
}

export function sameContent(lhs: Content | undefined, rhs: Content | undefined): boolean {
  return JSON.stringify(lhs) === JSON.stringify(rhs)
}

// MARK: - Reactions

/** An emoji on a message. Hermes keeps one per author (you, or the Bot); the Bot's model never sees yours. */
export interface Reaction {
  emoji: string
  byAgent: boolean
}

/** Reads the gateway's `{"emoji", "author"}` rows. */
export function reactionList(value: unknown): Reaction[] {
  return rows(value).flatMap((row) => {
    const emoji = str(field(row, 'emoji'))
    return emoji === undefined ? [] : [{ emoji, byAgent: str(field(row, 'author')) === 'agent' }]
  })
}

/** Your reactions after picking `emoji` (Tapback rules): the same one again removes it, a different one replaces it, `null` clears it. */
export function togglingReaction(emoji: string | null, reactions: Reaction[]): Reaction[] {
  const previous = reactions.find((reaction) => !reaction.byAgent)
  const next = reactions.filter((reaction) => reaction.byAgent)
  if (emoji !== null && previous?.emoji !== emoji) next.push({ emoji, byAgent: false })
  return next
}

// MARK: - Tool steps

export type StepState = 'running' | 'done' | 'failed'

/** One tool call the Bot made. */
export interface ToolStep {
  id: string
  name: string
  /** A short argument preview from the gateway, e.g. a file path or command. */
  context: string
  summary?: string
  /** Seconds. */
  duration?: number
  state: StepState
  /** How far a long step has got, when the tool says. */
  progress?: string
  /** What a `text_to_speech` call was asked to say, which becomes its voice memo's transcript. */
  spokenText?: string
  /** The audio files that call made, when the gateway said. */
  audioFiles?: string[]
  /** A `terminal` call's full command, and what it printed and exited with once it ends live (`botCommand.ts`). */
  command?: string
  output?: string
  exitCode?: number
}

// MARK: - History

/** A message from `session.resume`: the gateway's display projection of the stored history. */
export interface HistoryMessage {
  role: string
  text?: string
  /** Tool rows only. */
  name?: string
  context?: string
  toolCallId?: string
  /** Unix seconds, when the gateway knows it. */
  timestamp?: number
  /** The message's row in the store; reactions address it. */
  rowId?: number
  reactions: Reaction[]
  /** What kind of row this is, when it isn't an ordinary message. */
  displayKind?: string
  /** The short title Hermes gave a row of that kind. */
  displayText?: string
  /** Tool rows: the call's arguments. */
  args?: unknown
  /** The words a stopped reply got to: Hermes marks the turn's closing row so. */
  interrupted?: boolean
}

/** The message's date in ms, when the gateway gave one. */
export function historyDate(message: HistoryMessage): number | null {
  return message.timestamp === undefined ? null : message.timestamp * 1000
}

/** One row of `messages`; `null` for one without a role. Your messages lose what Hermes added for the model alone. */
export function parseHistoryMessage(row: unknown): HistoryMessage | null {
  const role = str(field(row, 'role'))
  if (role === undefined) return null
  const text = str(field(row, 'text'))
  const metadata = field(row, 'display_metadata')
  const message: HistoryMessage = { role, reactions: reactionList(field(metadata, 'reactions')) }
  if (text !== undefined) message.text = role === 'user' ? stripInjectedContext(text) : text
  const through = role === 'tool' ? callInside(row) : null
  const name = through?.name ?? str(field(row, 'name'))
  if (name !== undefined) message.name = name
  const context = through ? through.context : str(field(row, 'context'))
  if (context !== undefined) message.context = context
  const toolCallId = str(field(row, 'tool_call_id'))
  if (toolCallId !== undefined) message.toolCallId = toolCallId
  const timestamp = num(field(row, 'timestamp'))
  if (timestamp !== undefined) message.timestamp = timestamp
  const rowId = int(field(row, 'row_id'))
  if (rowId !== undefined) message.rowId = rowId
  const displayKind = str(field(row, 'display_kind'))
  if (displayKind !== undefined) message.displayKind = displayKind
  const displayText = str(field(metadata, 'display_text'))
  if (displayText !== undefined) message.displayText = displayText
  const args = through ? through.args : field(row, 'args')
  if (args !== undefined && args !== null) message.args = args
  if (field(metadata, 'interrupted') === true) message.interrupted = true
  return message
}

/**
 * The call inside a `tool_call`, which is how a Bot uses a tool Hermes keeps behind its tool search: every
 * plugin's, and some of Hermes's own. Live events name the tool itself; a stored row has the wrapper, with one
 * call in it. `null` for any other row, and for a wrapper Hermes couldn't take apart, which then shows as it is.
 */
function callInside(row: unknown): { name: string; args: unknown; context?: string } | null {
  if (str(field(row, 'name')) !== 'tool_call') return null
  const args = field(row, 'args')
  const calls = field(args, 'calls')
  if (calls !== undefined && rows(calls).length !== 1) return null
  const call = calls === undefined ? args : rows(calls)[0]
  const name = str(field(call, 'name'))
  if (!name) return null
  const label = rows(field(row, 'labels')).find((each) => str(field(each, 'name')) === name)
  const context = str(field(label, 'preview'))
  return { name, args: field(call, 'arguments'), ...(context === undefined ? {} : { context }) }
}

export function parseHistory(value: unknown): HistoryMessage[] {
  return withoutRewrittenTimes(rows(value).map(parseHistoryMessage).filter((message): message is HistoryMessage => message !== null))
}

/** A turn the gateway was still running when the app attached: what was asked and the reply streamed so far. */
export interface InflightTurn {
  user: string
  assistant: string
  displayKind?: string
  displayText?: string
}
