/**
 * Port of HermesKit/Stores/AppModel.swift's `route` and `handle`, and AppModel+Background.swift's
 * `reportActivity`: what the gateway sends on the link, and what this page tells it back.
 */
import type { GatewayEvent } from '@vendor/hermes/gateway-events'
import type { ServerRequest } from '@vendor/hermes/json-rpc-channel'
import { idleSeconds } from '@/lib/idle'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { sessionsChanged } from '@/model/gateway/sessionsChanged'

const earlyEventLimit = 256
/** Secrets and vault prompts with no chat to show them get no answer at all (see `handle`). */
const unansweredMethods = new Set(['secret', 'sudo', 'vault.unlock_prompt', 'vault.save_login', 'vault.code'])

/** Events for a session no chat holds yet, by session: what arrived while a chat attached. */
export class EarlyEvents {
  private bySession = new Map<string, GatewayEvent[]>()

  add(session: string, event: GatewayEvent) {
    const early = this.bySession.get(session) ?? []
    early.push(event)
    if (early.length > earlyEventLimit) early.shift()
    this.bySession.set(session, early)
  }

  take(session: string): GatewayEvent[] {
    const events = this.bySession.get(session) ?? []
    this.bySession.delete(session)
    return events
  }

  clear() {
    this.bySession.clear()
  }
}

/** Hands an event to the chat whose live session it belongs to, then to whoever listens (`events.on('event')`). */
export function route(model: GatewayModel, event: GatewayEvent) {
  const type: string = event.type
  if (type === 'sessions.changed') {
    // Some conversation changed, perhaps a read elsewhere; from Hermes 1.0 it says which.
    sessionsChanged(model, event.payload)
  } else if (type !== 'cron.changed' && !type.startsWith('display.') && event.session_id) {
    const session = event.session_id
    const threads = [...model.threads.values()]
    const thread = threads.find((item) => item.sessionId === session)
    if (thread) {
      thread.apply(event)
    } else if (event.seq !== undefined && threads.some((item) => item.isOpening)) {
      // A chat attaching knows its session only once the reply so far is read; a turn can end
      // meanwhile. Numbered events only, so the chat can tell which its snapshot already has.
      model.earlyEvents.add(session, event)
    }
  }
  model.events.emit('event', event)
}

/**
 * Answers the gateway's requests: approvals, questions and prompts go to their chat. Secrets and
 * vault prompts with no chat to show them get no answer: when no other app is attached, the gateway
 * answers a decline with a JSON error as the value, and would save that as the secret. Anything else
 * is declined as "not shown here" (4404), so another app, such as the official one, can answer, and
 * the gateway gives up at once when none can, so the Bot never waits on this page. Every request is
 * taken: one nobody takes is answered "can't" (-32601), which on the canonical protocol settles it
 * for every app.
 */
export function handle(model: GatewayModel, request: ServerRequest): boolean {
  const session = typeof request.params?.session_id === 'string' ? request.params.session_id : null
  const thread = session === null ? undefined : [...model.threads.values()].find((item) => item.sessionId === session)
  if (thread?.receive(request)) return true
  if (unansweredMethods.has(request.method)) return true
  request.decline?.(`Usual Bot can’t answer “${request.method}” requests.`)
  return true
}

/**
 * Tells Hermes whether you're at this page, for the chat on screen (`client.activity`), so its own
 * notifications and other plugins can stay quiet too. Repeats with every roster read; a page you
 * aren't at names no chat. A page knows only its own input, so it says `basis: 'page'`.
 */
export class ActivityReport {
  /** Whether the last report named a chat, so "none" is said once. */
  private hadSessions = false

  reset() {
    this.hadSessions = false
  }

  send(model: GatewayModel) {
    const link = model.onlineLink
    if (!link?.reportsActivity) return
    const visible = model.visibleContactId
    const session = model.isFocused && visible !== null ? model.threads.get(visible)?.sessionId : null
    const sessions = session ? [session] : []
    if (!sessions.length && !this.hadSessions) return
    this.hadSessions = sessions.length > 0
    void link.request('client.activity', { sessions, idle_seconds: idleSeconds(), basis: 'page' }).catch(() => undefined)
  }
}

/** Follows the tab being shown and focused, and saves as the page goes away. Returns the way to stop. */
export function watchPage(model: GatewayModel, changed: (visible: boolean, focused: boolean) => void): () => void {
  if (typeof document === 'undefined') return () => undefined
  const update = () => {
    const visible = document.visibilityState === 'visible'
    if (!visible) model.saveNow()
    changed(visible, visible && document.hasFocus())
  }
  const leaving = () => model.saveNow()
  document.addEventListener('visibilitychange', update)
  window.addEventListener('focus', update)
  window.addEventListener('blur', update)
  window.addEventListener('pagehide', leaving)
  return () => {
    document.removeEventListener('visibilitychange', update)
    window.removeEventListener('focus', update)
    window.removeEventListener('blur', update)
    window.removeEventListener('pagehide', leaving)
  }
}
