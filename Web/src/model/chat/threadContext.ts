/** What a chat gets from its gateway's model, and the small types `ChatThread` exports beside it. */
import type { GatewayEvent } from '@vendor/hermes/gateway-events'
import type { GatewayHTTP } from '@/gateway/http'
import type { Link } from '@/gateway/link'
import type { AgentAlert } from '@/model/chat/cachedThread'
import type { QueuedMessage } from '@/model/chat/queuedMessage'
import type { SidebarSummary } from '@/model/chat/sidebarSummary'
import type { HermesRestarter } from '@/model/chat/threadRestart'
import { Observable } from '@/model/observable'

/** What a chat gets from its gateway's model. Made by `GatewayModel`; tests make their own. */
export interface ThreadContext {
  readonly gatewayId: string
  /** The demo never connects: a chat there answers with a scripted reply. */
  readonly isDemo: boolean
  /** The socket while the gateway is online, else `null`. Every call about the chat carries `profile()`. */
  link(): Link | null
  /** The Bot's profile name. */
  profile(): string
  /** You've just seen this chat's replies so far, so the gateway can hear of it (`ReadSync.markRead`). */
  wasRead(): void
  /** The app just came back on screen: a reply that ends now ended while you were away (`comeBack.ts`). */
  isCatchingUp?(): boolean
  /** A side chat's start (ms, by the gateway's clock): it shows only what was said since (`saidSince`). `null` for a main chat. */
  startsAt?(): number | null
  /** An open finished, either way, so another chat can start opening. */
  openEnded(): void
  /** Takes the events for a session that came before this chat attached to it. */
  earlyEvents(sessionId: string): GatewayEvent[]
  /** What the sidebar shows of this chat changed: summary, unread count, mark or activity. */
  sidebarChanged(): void
  /** A reply or a request you aren't looking at, for notifications. */
  alert(alert: AgentAlert): void
  /** A request alerted about is over, by its alert's ID. */
  alertWithdrawn(id: string): void
  /** The chat is open under this stored session ID: the plugin hears it's one of Usual Bot's (`UsualPlugin.noteChat`). */
  chatOpened(sessionId: string): void
  /** Whether what you type into a prompt crosses a network unencrypted on its way to the gateway. Assumed so when absent. */
  isUnencrypted?(): boolean
  /** The gateway's HTTP API, for a background task's stored answer. Absent: the relay for `gatewayId`. */
  http?(): GatewayHTTP | null
  /** The gateway's address, for a page of Hermes's own Webapp (`threadFailures.ts`). */
  gatewayAddress?(): string
  /** You sent a message here. */
  sent?(): void
  /** What waits to send changed, for this app to keep beside the drafts (`threadOutbox.ts`). */
  outboxChanged?(outbox: QueuedMessage[]): void
  /** How `/restart` restarts Hermes (`threadRestart.ts`). */
  restarter?(): HermesRestarter | null
}

export type ThreadPhase = 'loading' | 'ready' | 'failed'

/** What the demo shows without a transcript: the sidebar's states. */
export interface DemoThreadState {
  unreadCount?: number
  needsYou?: boolean
  working?: boolean
  markedUnread?: boolean
  summary?: Partial<SidebarSummary>
}

/** Pinged for each word of a reply, which `ChatThread` doesn't tell its views of: subscribe to show `state.draft` as it grows. */
export class StreamSignal extends Observable {
  ping() {
    this.changed()
  }
}

export type Mixin = abstract new (...args: never[]) => unknown

/** Copies each mixin's methods and accessors onto `target`, as Swift's extensions add to one type. */
export function applyMixins(target: Mixin, mixins: Mixin[]) {
  for (const mixin of mixins) {
    for (const name of Object.getOwnPropertyNames(mixin.prototype)) {
      if (name === 'constructor') continue
      Object.defineProperty(target.prototype, name, Object.getOwnPropertyDescriptor(mixin.prototype, name)!)
    }
  }
}

