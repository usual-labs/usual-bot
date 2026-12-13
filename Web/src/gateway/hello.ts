/**
 * Port of HermesKit/Transport/JSONRPCChannel+Hello.swift.
 *
 * Hermes 1.0 folds a reconnect's first calls into one (`client.hello`, read from the 1.0 source,
 * `gateway/session_hello.py`): the capabilities, and each open chat's `session.events.since`, in one
 * round trip. The gateway reads each window through the same handler as the call it replaces, so it
 * also sets the socket's replay cursor that the chat's `session.resume` writes from
 * (`catchUpBotChat`).
 *
 * Unlike the Mac's, the hello here doesn't replace `client.capabilities`: Hermes's own client (v0.23.6,
 * vendored) sends that as the ready frame arrives, and the hello applies the same declaration again,
 * key by key (`tui_gateway/connection_capabilities.py`). So it goes only when chats have a place to
 * catch up from. `GatewayLink` decides when.
 */
import { field, type JSONObject, rows, str } from '@/gateway/json'
import type { RejoinPoint } from '@/model/chat/botChat'

/** Where an open chat left off on the last link, as `client.hello` asks for it. */
export interface ReplayCursor {
  /** The Bot whose session it is: the gateway routes a session by its profile. */
  profile: string
  point: RejoinPoint
}

/** One chat's part of a `client.hello` answer. */
export type HelloReplay =
  /** The `session.events.since` answer, as that call gives it. */
  | { kind: 'events'; window: unknown }
  /** `not_found`: Hermes no longer has the session. */
  | { kind: 'gone' }

/** Hermes takes at most this many sessions in one hello (`MAX_HELLO_SESSIONS`). */
export const helloLimit = 256

/** The hello for `cursors`: the first cursor for each session, at most `helloLimit` of them. */
export function helloRequest(cursors: ReplayCursor[]): { params: JSONObject; asked: Map<string, ReplayCursor> } {
  const asked = new Map<string, ReplayCursor>()
  const watermarks: JSONObject = {}
  const epochs: JSONObject = {}
  const profiles: JSONObject = {}
  for (const cursor of cursors) {
    const session = cursor.point.sessionId
    if (asked.has(session) || asked.size >= helloLimit) continue
    asked.set(session, cursor)
    watermarks[session] = cursor.point.sequence
    epochs[session] = cursor.point.epoch
    profiles[session] = cursor.profile
  }
  return {
    params: { capabilities: { server_requests: true }, watermarks, session_epochs: epochs, session_profiles: profiles },
    asked
  }
}

const samePoint = (lhs: RejoinPoint, rhs: RejoinPoint) => lhs.sessionId === rhs.sessionId && lhs.epoch === rhs.epoch && lhs.sequence === rhs.sequence

/** Each chat's window from one socket's `client.hello`, kept until the chat catches up. */
export class HelloWindows {
  private windows = new Map<string, { point: RejoinPoint; replay: HelloReplay }>()

  /** Keeps the answer's windows for the sessions `asked`. Returns how many it kept. */
  keep(result: unknown, asked: Map<string, ReplayCursor>): number {
    let kept = 0
    for (const entry of rows(field(result, 'per_session_replay'))) {
      const session = str(field(entry, 'session_id'))
      const cursor = session === undefined ? undefined : asked.get(session)
      if (session === undefined || !cursor) continue
      const error = str(field(entry, 'error'))
      if (error === undefined) this.windows.set(session, { point: cursor.point, replay: { kind: 'events', window: entry } })
      else if (error === 'not_found') this.windows.set(session, { point: cursor.point, replay: { kind: 'gone' } })
      // Refused for now, not gone: the chat asks on its own, as without the hello.
      else continue
      kept += 1
    }
    // `open_requests` isn't handed on: each chat's `session.resume` that follows lists the same
    // requests, and that's how they reach the chat, once.
    return kept
  }

  /**
   * The window for the chat catching up from `point`, once. `null` when there's none, or it was
   * asked from elsewhere, as when the chat took in events after the hello went.
   */
  take(point: RejoinPoint): HelloReplay | null {
    const window = this.windows.get(point.sessionId)
    if (!window) return null
    this.windows.delete(point.sessionId)
    return samePoint(window.point, point) ? window.replay : null
  }

  clear() {
    this.windows.clear()
  }
}
