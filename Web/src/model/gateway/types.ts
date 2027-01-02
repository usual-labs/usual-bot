/**
 * What a `GatewayModel` is made with and what it tells its listeners (the Swift model's closure
 * properties: `agentAlerted`, `alertWithdrawn`, `alertsCleared`).
 */
import type { GatewaySummary } from '@shared/api'
import type { GatewayEvent } from '@vendor/hermes/gateway-events'
import type { NamedGateway } from '@/gateway/errors'
import type { GatewayHTTP } from '@/gateway/http'
import type { Link } from '@/gateway/link'
import type { ChatThread, ThreadContext } from '@/model/chat/ChatThread'
import type { AgentAlert, CachedRoom, CachedThread } from '@/model/chat/cachedThread'
import type { Contact } from '@/model/contact'
import type { SharedStore } from '@/model/gateway/store'
import type { OfflineCache } from '@/model/offline/OfflineCache'
import type { RoomContext, RoomThread } from '@/model/rooms/RoomThread'
import type { RoomSummary } from '@/model/rooms/room'
import type { SocketFactory } from '@/model/screen/socket'

export type ThreadFactory = (context: ThreadContext, contactId: string, cached?: CachedThread) => ChatThread
export type RoomFactory = (context: RoomContext, summary: RoomSummary, cached?: CachedRoom) => RoomThread

export interface GatewayModelOptions {
  summary: GatewaySummary
  /** The demo never connects (`src/demo`). */
  isDemo?: boolean
  /** Tests pass a fake link; the demo has none. */
  makeLink?: (gatewayId: string, gateway: () => NamedGateway) => Link
  http?: GatewayHTTP | null
  /** How its other sockets are opened: the iPhone dials them itself. */
  openSocket?: SocketFactory
  cache?: OfflineCache
  sharedStore?: SharedStore
  /** How chats and rooms are made. The chat port fills in `ChatThread` itself, or passes a subclass here. */
  makeThread?: ThreadFactory
  makeRoom?: RoomFactory
}

export interface GatewayModelEvents {
  /** Every event the gateway sends, after it was routed: for features following `cron.changed`, `display.*` and the like. */
  event: GatewayEvent
  /** A reply or a request you aren't looking at, for notifications. Rooms are contacts too. */
  alert: { contact: Contact; alert: AgentAlert }
  /** A request alerted about is over; its alert's ID. */
  alertWithdrawn: string
  /** You've seen a chat (its ID), or left the gateway (`null`): what was said about it can go. */
  alertsCleared: string | null
  /** A Bot renamed on the gateway: whatever a feature keeps under `from` moves to `to`. */
  agentMoved: { from: string; to: string }
  /** A Bot that's gone: whatever a feature keeps for it can go. */
  agentForgotten: string
  /** A side chat was deleted (its ID): its tab can go. */
  sideChatGone: string
  /** You sent a message to a chat or room (its ID), however it went. */
  sent: string
  /** The link came up (again). */
  online: undefined
  rosterRead: undefined
  /** The plugin's revision of the settings you sync (`model/settings/Synced.ts`), each time it says. */
  settingsSynced: number
  /** The gateway's sign-in ended (the relay closed with 4401), in words. `AppModel` handles it. */
  signInEnded: string
}

