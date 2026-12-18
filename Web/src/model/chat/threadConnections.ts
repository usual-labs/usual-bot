/**
 * Port of HermesKit/Chat/ChatThread+Connections.swift: the Connect card. A mixin of `ChatThread`.
 *
 * `connection.request` opens a card, `connection.update` moves it; both carry every app. The card
 * only says skip, approve or try again: whether an app connected is Hermes's to report.
 */
import type { GatewayEvent } from '@vendor/hermes/gateway-events'
import { field } from '@/gateway/json'
import { rpcCode, describeConnectorError, type ConnectionTarget } from '@/model/apps/connectionTarget'
import type { ChatThread } from '@/model/chat/ChatThread'
import {
  applyConnectionFrame,
  approveAnswer,
  type ConnectionCard,
  connectionOffer,
  type ConnectionRequest,
  connectionRespondParams,
  continueAnswer,
  endNotices,
  isResolved,
  isSettled,
  openTargets,
  parseConnectionRequest,
  retryParams,
  skipAnswer,
  titlesOf
} from '@/model/chat/connectionRequest'

export class ThreadConnections {
  applyConnection(this: ChatThread, event: GatewayEvent) {
    const sessionId = event.session_id ?? this.sessionId
    if (sessionId === null || sessionId === undefined) return
    const payload: unknown = event.payload
    if (event.type === 'connection.request' && this.connection?.request.id !== field(payload, 'op_id')) {
      const request = parseConnectionRequest(payload, sessionId)
      if (request) this.showConnection(request)
      return
    }
    const card = this.connection
    const moved = card ? applyConnectionFrame(card.request, payload) : null
    if (!card || !moved) return
    this.connection = { ...card, request: moved }
    if (isSettled(moved)) this.endConnection()
  }

  /**
   * Takes the request Hermes still waits on when the chat attaches (`pending_connection`, sent only
   * while it's open). One shown here that Hermes no longer has ended while this page was away, and
   * how it ended isn't known.
   */
  adoptConnection(this: ChatThread, pending: unknown) {
    const request = this.sessionId !== null && pending !== null && typeof pending === 'object' ? parseConnectionRequest(pending, this.sessionId) : null
    if (request && !isSettled(request)) return this.showConnection(request)
    const card = this.connection
    if (!card) return
    this.connection = null
    const names = titlesOf(openTargets(card.request))
    if (names !== '') this.state.addNotice(`The request to connect ${names} ended while this device was away.`)
  }

  showConnection(this: ChatThread, request: ConnectionRequest) {
    let card: ConnectionCard = { request, opened: [], busy: [], problem: null }
    const shown = this.connection
    if (shown && shown.request.id === request.id) {
      // The same request again (a reattach): keep what this page knows about it.
      card = { ...card, opened: shown.opened, request: shown.request.seq > request.seq ? shown.request : request }
    }
    this.connection = card
    if (isSettled(card.request)) this.endConnection()
  }

  /** The request is over: the card goes, and the chat says how it ended. */
  endConnection(this: ChatThread) {
    const card = this.connection
    if (!card) return
    this.connection = null
    for (const line of endNotices(card.request)) this.state.addNotice(line)
    this.announceRequests()
  }

  // MARK: - Your answers

  /** Connect: returns the sign-in page to open, or tells Hermes to go ahead with an MCP install or switch-on and returns `null`. */
  connect(this: ChatThread, target: ConnectionTarget): string | null {
    const card = this.connection
    if (!card || !card.request.targets.some((item) => item.name === target.name)) return null
    const offer = connectionOffer(target)
    if (offer.kind === 'signIn') {
      this.connection = { ...card, opened: [...new Set([...card.opened, target.name])], problem: null }
      this.update()
      if (this.isDemo) {
        this.demoConnect(target.name)
        return null
      }
      return offer.url
    }
    if (offer.kind === 'approve') this.sendConnectionAnswer(target.name, approveAnswer(target.name))
    return null
  }

  /** Try Again after a failure or an expired link. A hosted app gets a fresh link from `connectors.connect`; an MCP server runs again through `connection.respond`. */
  retryConnection(this: ChatThread, target: ConnectionTarget) {
    const card = this.connection
    if (connectionOffer(target).kind !== 'retry' || !card) return
    this.connection = { ...card, opened: card.opened.filter((name) => name !== target.name) }
    this.update()
    if (target.kind !== 'connector') return this.sendConnectionAnswer(target.name, approveAnswer(target.name))
    const link = this.context.link()
    if (!link) return
    const request = card.request
    this.setConnectionBusy(target.name, true)
    void link
      .request('connectors.connect', retryParams(request, target.name), 45_000)
      .then(
        (snapshot) => {
          const current = this.connection
          if (!current || current.request.id !== request.id) return
          this.connection = { ...current, request: applyConnectionFrame(current.request, snapshot) ?? current.request, problem: null }
        },
        (error) => this.connectionFailed(error, request)
      )
      .finally(() => this.setConnectionBusy(target.name, false))
  }

  /** Not now, for every app still waiting. Hermes tells the Bot you skipped them. */
  skipConnection(this: ChatThread) {
    const card = this.connection
    if (!card || openTargets(card.request).length === 0) return
    if (this.isDemo) return this.demoSettle((target) => (isResolved(target) ? target : { ...target, state: 'skipped' }))
    this.sendConnectionAnswer(null, skipAnswer(card.request))
  }

  /** Done, on a list of apps: the Bot goes on with whatever you connected. */
  finishConnecting(this: ChatThread) {
    if (!this.connection) return
    if (this.isDemo) {
      this.connection = null
      return this.update()
    }
    this.sendConnectionAnswer(null, continueAnswer)
  }

  /** Sends one answer. The card moves when Hermes's next frame says so, not before. */
  sendConnectionAnswer(this: ChatThread, name: string | null, result: unknown) {
    const card = this.connection
    const link = this.context.link()
    if (!card || !link) return
    const request = card.request
    const names = name !== null ? [name] : openTargets(request).map((target) => target.name)
    for (const item of names) this.setConnectionBusy(item, true)
    void link
      .request('connection.respond', connectionRespondParams(request, result))
      .then(
        (reply) => {
          const current = this.connection
          if (field(reply, 'settled') !== true || current?.request.id !== request.id || isSettled(current.request)) return
          // The frame saying so may come after the answer.
          let targets = current.request.targets
          if (result === continueAnswer) {
            // Went on without the rest.
          } else if (JSON.stringify(result) === JSON.stringify(skipAnswer(request))) {
            targets = targets.map((target) => (isResolved(target) ? target : { ...target, state: 'skipped' as const }))
          }
          this.connection = { ...current, request: { ...current.request, targets, ending: result === continueAnswer ? 'continue' : 'all_resolved' } }
          this.endConnection()
        },
        (error) => this.connectionFailed(error, request)
      )
      .finally(() => {
        for (const item of names) this.setConnectionBusy(item, false)
      })
  }

  setConnectionBusy(this: ChatThread, name: string, busy: boolean) {
    const card = this.connection
    if (!card) return
    const others = card.busy.filter((item) => item !== name)
    this.connection = { ...card, busy: busy ? [...others, name] : others }
    this.update()
  }

  connectionFailed(this: ChatThread, error: unknown, request: ConnectionRequest) {
    const card = this.connection
    if (!card || card.request.id !== request.id) return
    if (rpcCode(error) === 4004) {
      // Hermes already let go of it: answered on another device, or over.
      this.connection = null
      const names = titlesOf(openTargets(request))
      if (names !== '') this.state.addNotice(`The request to connect ${names} had already ended.`)
      this.announceRequests()
      return this.update()
    }
    this.connection = { ...card, problem: describeConnectorError(error) }
    this.update()
  }
}
