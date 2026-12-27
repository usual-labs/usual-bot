/**
 * Every call to the gateway, every reply it sends and every change of the link, with its timings,
 * for the trials' log (`watch.ts`). It holds which call and how long, never what was in it.
 */
import type { GatewayEvent } from '@vendor/hermes/gateway-events'
import { field } from '@/gateway/json'
import type { Link } from '@/gateway/link'
import type { AppModel } from '@/model/AppModel'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { connectionCode } from '@/model/report/errorCode'
import { safeWords, stopwatch, Tally, watch } from '@/model/watch/watch'

/** One reply under way, from the message that asked for it. */
interface Turn {
  asked: number | null
  started: number
  first: number | null
  last: number
  longestGap: number
  pieces: number
  chars: number
  tools: number
}

const turnEvents = new Set(['message.start', 'message.delta', 'message.complete', 'tool.start'])

/** A chat's ID is the gateway's; its last four letters tell two chats in one log apart. */
export const shortId = (id: unknown): string | null => (typeof id === 'string' && id !== '' ? id.slice(-4) : null)

export class TurnWatch {
  private readonly turns = new Map<string, Turn>()
  private readonly asked = new Map<string, number>()

  constructor(private readonly now: () => number = Date.now) {}

  submitted(session: string) {
    this.asked.set(session, this.now())
  }

  heard(event: GatewayEvent) {
    const session = typeof event.session_id === 'string' ? event.session_id : ''
    if (session === '' || !turnEvents.has(event.type)) return
    const now = this.now()
    let turn = this.turns.get(session)
    if (event.type === 'message.start' || !turn) {
      if (event.type === 'message.complete') return
      turn = { asked: this.asked.get(session) ?? null, started: now, first: null, last: now, longestGap: 0, pieces: 0, chars: 0, tools: 0 }
      this.asked.delete(session)
      this.turns.set(session, turn)
      watch('turn.start', { chat: shortId(session), wait_ms: turn.asked === null ? null : now - turn.asked, replayed: event.replayed || null })
    }
    if (event.type === 'tool.start') turn.tools++
    if (event.type === 'message.delta') {
      const text = field(event.payload, 'text')
      if (turn.first === null) {
        turn.first = now
        watch('turn.first', { chat: shortId(session), ms: now - (turn.asked ?? turn.started) })
      } else turn.longestGap = Math.max(turn.longestGap, now - turn.last)
      turn.last = now
      turn.pieces++
      turn.chars += typeof text === 'string' ? text.length : 0
    }
    if (event.type === 'message.complete') {
      this.turns.delete(session)
      watch('turn.done', {
        chat: shortId(session),
        ms: now - (turn.asked ?? turn.started),
        first_ms: turn.first === null ? null : turn.first - (turn.asked ?? turn.started),
        pieces: turn.pieces,
        chars: turn.chars,
        gap_ms: turn.longestGap,
        tools: turn.tools
      })
    }
  }
}

/** A call slower than this is written as it's still waiting, so a stuck one shows without an end. */
const slowMs = 5_000
const watched = new WeakSet<object>()

/** Writes each call on `link` down. The link keeps its own `request`: this one goes in front of it, once. */
export function watchLink(link: Link, turns = new TurnWatch()): () => void {
  const events = new Tally('events.heard')
  if (!watched.has(link)) {
    watched.add(link)
    const request = link.request.bind(link)
    let waiting = 0
    link.request = async <T>(method: string, params: Record<string, unknown> = {}, timeoutMs?: number): Promise<T> => {
      const ms = stopwatch()
      const behind = waiting++
      if (method === 'prompt.submit' && typeof params.session_id === 'string') turns.submitted(params.session_id)
      const slow = setTimeout(() => watch('call.slow', { method, ms: ms(), behind }), slowMs)
      try {
        const answer = await request<T>(method, params, timeoutMs)
        watch('call.done', { method, ms: ms(), behind, chat: shortId(params.session_id) })
        return answer
      } catch (error) {
        watch('call.failed', { method, ms: ms(), behind, code: (error as { code?: number } | null)?.code ?? null, words: safeWords(error) })
        throw error
      } finally {
        clearTimeout(slow)
        waiting--
      }
    }
  }
  let status = ''
  let attempts = 0
  const changed = () => {
    if (link.status === status) return
    const from = status
    status = link.status
    if (status === 'online') {
      watch('link.online', { attempts, offline_ms: link.offlineSince === null ? null : Math.max(0, Date.now() - link.offlineSince), from: from || null })
      attempts = 0
    } else if (status === 'reconnecting' || status === 'offline') {
      watch('link.dropped', { attempt: attempts++, state: status, network: link.hasNetwork, code: link.lastClose?.code ?? null, reason: connectionCode(link.lastClose ?? null, link.hasNetwork) })
    } else watch('link.state', { state: status })
  }
  const stops = [
    link.subscribe(changed),
    link.onEvent((event) => {
      events.add(event.type)
      turns.heard(event)
    }),
    () => events.flush()
  ]
  changed()
  return () => stops.forEach((stop) => stop())
}

/** Follows whichever gateway is in use. Returns the way to stop. */
export function watchApp(app: AppModel): () => void {
  let current: GatewayModel | null = null
  let stopLink: (() => void) | null = null
  let reads = -1
  const follow = () => {
    if (app.active !== current) {
      stopLink?.()
      current = app.active
      reads = -1
      watch('gateway.in_use', { kind: current === null ? 'none' : current.isDemo ? 'demo' : 'real' })
      stopLink = current?.link ? watchLink(current.link) : null
    }
    if (current && current.rosterReads !== reads) {
      reads = current.rosterReads
      watch('roster.read', { count: reads, bots: current.contacts.length })
    }
  }
  const stopApp = app.subscribe(follow)
  let stopGateway: (() => void) | null = null
  let followed: GatewayModel | null = null
  const followGateway = () => {
    if (app.active === followed) return
    stopGateway?.()
    followed = app.active
    stopGateway = followed?.subscribe(follow) ?? null
  }
  const stopFollowing = app.subscribe(followGateway)
  follow()
  followGateway()
  return () => {
    stopApp()
    stopFollowing()
    stopGateway?.()
    stopLink?.()
  }
}
