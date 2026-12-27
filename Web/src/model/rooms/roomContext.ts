/**
 * Port of HermesKit/Rooms/RoomThread.swift's `channel`, `PendingMessage` and `userEventID`: what a
 * room gets from its gateway's model, and the small types `RoomThread` exports beside it.
 */
import { uuid } from '@/gateway/json'
import type { Link } from '@/gateway/link'
import type { AgentAlert } from '@/model/chat/cachedThread'
import { sha256Hex } from '@/model/rooms/sha256'

/** What a room gets from its gateway's model. */
export interface RoomContext {
  readonly gatewayId: string
  readonly isDemo: boolean
  /** The socket while the gateway is online, else `null`. */
  link(): Link | null
  /** What the sidebar shows of this room changed: preview, unread count or activity. */
  sidebarChanged(): void
  alert(alert: AgentAlert): void
  alertWithdrawn(id: string): void
  /** You sent a message here. */
  sent?(): void
}

export type RoomPhase = 'loading' | 'ready' | 'failed'

export interface DemoRoomState {
  preview?: string
  unreadCount?: number
  needsYou?: boolean
  working?: boolean
}

/** Your message, sent but not yet back in the log. */
export interface PendingRoomMessage {
  id: string
  text: string
  /** The log event ID the gateway gives it: `user:` + SHA-256 of the client's event ID. */
  eventId: string
  /** The names of the files going with it. */
  files?: string[]
}

/** The gateway files a user message under `user:` + SHA-256 of the client's event ID. */
export function userEventId(clientId: string): string {
  return 'user:' + sha256Hex(clientId)
}

export const stopParams = (roomId: string) => ({ room_id: roomId, cancel_id: `usualbot-${uuid()}` })

/** Runs `read` now, then `interval` ms after each run ends, until the returned function is called. */
export function pollEvery(interval: number | (() => number), read: () => Promise<void>): () => void {
  let watching = true
  let timer: ReturnType<typeof setTimeout> | null = null
  const tick = async () => {
    await read()
    if (watching) timer = setTimeout(tick, typeof interval === 'number' ? interval : interval())
  }
  void tick()
  return () => {
    watching = false
    if (timer !== null) clearTimeout(timer)
  }
}
