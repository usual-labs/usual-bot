/**
 * Port of the ChatThread surface UsualUI/Call/*.swift uses (`state`, `canSend`, `send`, `stop`),
 * HermesKit/Voice/VoiceLive.swift's `ChatThread.delegate` and `liveHistory`, and the call's shared
 * types from UsualUI/Call/VoiceCall.swift and LiveCall.swift's `CallEngine`.
 *
 * Calls reach the chat through `CallThread` rather than ChatThread itself, so they can run against
 * a fake in tests and against whatever the chat port grows (`callThreadFor`).
 */
import type { ChatThread } from '@/model/chat/ChatThread'
import { splitAttachments } from '@/model/chat/attachment'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import type { Observable } from '@/model/observable'
import { liveHistory, type LiveTurn } from '@/model/voice/voiceLive'

export type CallPhase =
  | { kind: 'starting' }
  | { kind: 'listening' }
  /** Your words are sent; the reply hasn't started. */
  | { kind: 'thinking' }
  | { kind: 'speaking' }
  | { kind: 'ended' }
  | { kind: 'failed'; message: string }

/** One side's words in the call's transcript. */
export interface CallLine {
  id: number
  fromYou: boolean
  text: string
}

/** What the call panel shows and controls, whichever engine runs the call. */
export interface CallEngine extends Observable {
  readonly phase: CallPhase
  readonly transcript: readonly CallLine[]
  /** Your words as they're recognised, before they join the transcript. */
  readonly heard: string
  /** The last 0.7 s of loudness, 0…1, for the dots. */
  readonly levels: readonly number[]
  muted: boolean
  start(): Promise<void>
  end(): void
}

/** The chat a call talks in. */
export interface CallThread {
  /** Attached to the gateway, so a message can go. */
  readonly canSend: boolean
  readonly isRunning: boolean
  readonly items: readonly TranscriptItem[]
  /** The reply streaming in right now. */
  readonly draft: string
  /** Waiting on an approval or a secret in the chat. */
  readonly needsYou: boolean
  send(text: string): void
  stop(): void
  /** Something the voice handed to Hermes, as your message with the spoken exchange for the model alone. */
  delegate(prompt: string, spokenContext: string): Promise<void>
  /** The chat so far as GPT-Live's seed history. */
  history(): unknown[]
}

let lineIds = 0
export function callLine(fromYou: boolean, text: string): CallLine {
  return { id: ++lineIds, fromYou, text }
}

export const callLevelCount = 14

/** The reply to your last words: the assistant messages after `start`, and the one streaming in. */
export function replyText(thread: Pick<CallThread, 'items' | 'draft'>, start: number): string {
  const parts: string[] = []
  for (const item of thread.items.slice(start)) if (item.content.kind === 'assistant') parts.push(item.content.text)
  if (thread.draft) parts.push(thread.draft)
  return parts.join('\n\n')
}

/** The tool the reply is running now, if any. */
export function currentTool(thread: Pick<CallThread, 'items'>, start: number): string | null {
  const items = thread.items
  if (start >= items.length) return null
  const last = items[items.length - 1]?.content
  if (last?.kind !== 'activity') return null
  return [...last.steps].reverse().find((step) => step.state === 'running')?.name ?? null
}

/** The text turns of a chat, for `liveHistory`. */
export function liveTurns(items: readonly TranscriptItem[]): LiveTurn[] {
  return items.flatMap((item): LiveTurn[] => {
    if (item.content.kind === 'user') return [{ role: 'user', text: splitAttachments(item.content.text).text }]
    if (item.content.kind === 'assistant') return [{ role: 'assistant', text: item.content.text }]
    return []
  })
}

interface ThreadStateLike {
  items: readonly TranscriptItem[]
  isRunning: boolean
  draft: string
}

/** What the chat port may offer; read loosely, as it lands piece by piece. */
interface ChatPortLike {
  state?: ThreadStateLike
  canSend?: boolean
  isAttached?: boolean
  needsYou?: boolean
  send?: (text: string, extra?: Record<string, unknown>) => unknown
  stop?: () => unknown
  interrupt?: () => unknown
  delegate?: (prompt: string, spokenContext: string) => Promise<void>
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** A call's view of a Bot's chat. */
export function callThreadFor(thread: ChatThread): CallThread {
  const port = thread as unknown as ChatPortLike
  const adapter: CallThread = {
    get canSend() {
      return port.canSend ?? port.isAttached ?? false
    },
    get isRunning() {
      return port.state?.isRunning ?? false
    },
    get items() {
      return port.state?.items ?? []
    },
    get draft() {
      return port.state?.draft ?? ''
    },
    get needsYou() {
      return port.needsYou === true
    },
    send(text) {
      port.send?.(text)
    },
    stop() {
      if (port.stop) port.stop()
      else port.interrupt?.()
    },
    async delegate(prompt, spokenContext) {
      if (port.delegate) return port.delegate(prompt, spokenContext)
      const words = prompt.trim()
      if (!words || !adapter.canSend) return
      // A reply still running is stopped first: the newest request wins.
      if (adapter.isRunning) {
        adapter.stop()
        for (let tries = 0; tries < 50 && adapter.isRunning; tries++) await wait(100)
      }
      port.send?.(words, { surface: 'voice-live', voice_context: spokenContext.slice(-6_000) })
    },
    history() {
      return liveHistory(liveTurns(adapter.items))
    }
  }
  return adapter
}
