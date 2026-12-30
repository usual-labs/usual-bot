/** A mixin of `ChatThread`. */
import type { GatewayEvent } from '@vendor/hermes/gateway-events'
import type { ServerRequest } from '@vendor/hermes/json-rpc-channel'
import { field, str, uuid } from '@/gateway/json'
import { plainMarkdown } from '@/model/chat/agentAlert'
import { bannerText } from '@/model/chat/notificationBanner'
import { computerAskIn } from '@/model/screen/computerAsk'
import { lastExchange } from '@/model/chat/botTalk'
import type { ChatThread } from '@/model/chat/ChatThread'
import { parseChatModel, parseChatUsage } from '@/model/chat/chatModel'
import { terminalBackendOf } from '@/model/chat/terminalBackend'
import { connectionAlertText } from '@/model/chat/connectionRequest'
import { parseApproval, parseClarify, parseSecret, parseVault, secretAsk, shortCommand, vaultMethods } from '@/model/chat/prompts'
import { waitingAsk } from '@/model/chat/approvalWords'
import { adoptTurnStart } from '@/model/chat/replyTime'
import { type HistoryMessage, isReply, type TranscriptItem } from '@/model/chat/transcriptItem'
import { failureAlertText } from '@/model/chat/turnFailure'

export class ThreadEvents {
  /**
   * The turn now running, or about to end, answers another Bot's message: what it does folds into
   * that exchange. A turn started on another device after it is yours, its message shown once known.
   */
  get turnIsForABot(): boolean {
    const thread = this as unknown as ChatThread
    const exchange = lastExchange(thread.state.items)
    return exchange !== null && exchange.start >= (thread.elsewhereTurnStart ?? 0)
  }

  applyEvent(this: ChatThread, event: GatewayEvent) {
    const type: string = event.type
    const payload: unknown = event.payload
    if (event.seq !== undefined) {
      this.lastSeq = Math.max(this.lastSeq, event.seq)
      this.seqKnown = true
    }
    switch (type) {
      case 'session.replay_gap':
        // This page fell too far behind, and the gateway stopped sending it the chat. The next
        // roster read attaches again and reloads it.
        this.detach()
        return
      case 'session.reclaimed':
        // Hermes took the live chat back from every app, mostly for having been idle. The stored chat is
        // fine, and the same read attaches again.
        if (this.state.isRunning) this.state.addNotice('Hermes closed this chat, so its reply may have stopped.')
        this.detach()
        return this.update()
      case 'request.cancel':
        this.withdraw(payload)
        this.announceRequests()
        return this.update()
      case 'session.info':
        this.model = parseChatModel(payload) ?? this.model
        this.terminalBackend = terminalBackendOf(payload) ?? this.terminalBackend
        this.adoptGoalTurns(payload)
        this.showTurnElsewhere(payload)
        adoptTurnStart(this.state, payload)
        this.adoptQueue(payload)
        return this.update()
      case 'session.control.update':
        this.adoptGoal(field(payload, 'control'), true)
        return this.update()
      case 'connection.request':
      case 'connection.update':
        this.applyConnection(event)
        this.announceRequests()
        return this.update()
      case 'btw.complete':
        this.receiveSideAnswer(payload)
        return this.update()
      case 'background.complete':
        this.receiveBackgroundResult(payload)
        return this.update()
    }
    if (type === 'message.complete') {
      const usage = parseChatUsage(field(payload, 'usage'))
      if (usage) this.usage = usage
    }
    // Sending from here marks the turn running before the gateway says it started. A turn Hermes
    // began itself brings its own line.
    if (type === 'message.start' && !this.state.isRunning && field(payload, 'display_kind') === undefined) {
      this.elsewhereTurnStart = this.state.items.length
      this.elsewherePrompt = null
    }
    const wasRunning = this.state.isRunning
    const itemsBefore = this.state.items.length
    // A reply to another Bot goes back to it; that Bot's report to you is the news.
    const forABot = this.turnIsForABot
    if (type === 'message.delta') {
      this.applyWords(event)
      if (this.isVisible) this.lastViewed = Date.now()
      return
    }
    // Only the reply's time takes these: nothing shows them, and a model that shares its reasoning sends many a second.
    if (type === 'thinking.delta' || type === 'reasoning.delta') {
      this.state.apply(event)
      if (this.isVisible) this.lastViewed = Date.now()
      return
    }
    // A gateway that can't list helpers stops them all with the reply. Marked before the reply ends,
    // so they're kept in the chat as stopped rather than left out.
    if (type === 'message.complete' && field(payload, 'status') === 'interrupted' && !this.helperControls) this.state.live.stopRunningHelpers()
    this.state.apply(event)
    if (type === 'notification.show') this.fadeNotices()
    if (type === 'message.complete' && wasRunning && !this.isVisible && !forABot) {
      const reply = this.state.items
        .slice(Math.min(itemsBefore, this.state.items.length))
        .filter(isReply)
        .pop()
      const failure = this.state.failure
      if (reply) {
        this.unreadCount += 1
        if (!this.widgetTurnRunning) this.announce(reply)
      } else if (!this.widgetTurnRunning && failure && failure.reason.kind !== 'stopped') {
        // No reply to show, but you'd otherwise wait for one.
        this.context.alert({ id: uuid(), kind: 'message', preview: failureAlertText(failure) })
      }
    }
    if (type === 'message.complete') this.cancelRetryIfStale()
    // A queued message taken back sends one too, with no status: no turn ended.
    if (type === 'message.complete' && (field(payload, 'status') !== undefined || field(payload, 'outcome') !== 'cancelled')) {
      this.widgetTurnRunning = false
      this.turnsEnded += 1
      this.stopFailure = null
    }
    if (type === 'message.start') this.isCheckingGoal = false
    if (type === 'message.complete') {
      this.finishTurnElsewhere(payload)
      this.goalReplyEnded(payload)
      // The turn may have left a process running, or one it watched may have ended.
      this.checkProcesses()
      if (field(payload, 'status') === 'interrupted') this.helpersAfterStop()
      this.outboxAfterReply(payload)
    }
    if (this.isVisible) {
      this.lastViewed = Date.now()
      if (type === 'message.complete') {
        if (!this.isMarkedUnread) this.context.wasRead()
        // A reply you watched come in: what loads next isn't news.
        if (!this.state.replayingEvents && !this.context.isCatchingUp?.()) this.dropOpening()
      }
    }
    this.update()
    if (type === 'message.complete' && this.isDemo) {
      this.startNextDemoQueued()
      this.continueDemoGoal(payload)
    }
  }

  /**
   * A reply's words, which the views show from `state.draft` as `streaming` pings: they change the
   * state without telling the views, so a reply doesn't lay the chat out again a few words at a time.
   * The views hear only of what they show: words starting.
   */
  applyWords(this: ChatThread, event: GatewayEvent) {
    const started = this.state.showsWords
    this.state.apply(event)
    this.streaming.ping()
    if (this.state.showsWords !== started) this.update()
  }

  /** A request for this chat's session. True when it's shown: approvals, questions, secrets and vault prompts. */
  receiveRequest(this: ChatThread, request: ServerRequest): boolean {
    let shown = false
    if (vaultMethods.has(request.method)) {
      const prompt = parseVault(request)
      if (prompt) {
        if (!this.vaultPrompts.some((item) => item.id === prompt.id)) this.vaultPrompts = [...this.vaultPrompts, prompt]
        shown = true
      }
    } else {
      const approval = parseApproval(request)
      const question = approval ? null : parseClarify(request)
      const secret = approval || question ? null : parseSecret(request)
      if (approval && !this.approvals.some((item) => item.id === approval.id)) this.approvals = [...this.approvals, approval]
      if (question && !this.questions.some((item) => item.id === question.id)) this.questions = [...this.questions, question]
      if (secret && !this.secrets.some((item) => item.id === secret.id)) this.secrets = [...this.secrets, secret]
      shown = approval !== null || question !== null || secret !== null
    }
    if (!shown) return false
    this.liveRequests.set(request.id, request)
    this.announceRequests()
    this.update()
    return true
  }

  /** Notices Hermes means to leave by themselves go once you've had their time to read them, counted from when the chat is on screen. */
  fadeNotices(this: ChatThread) {
    if (!this.isVisible) return
    for (const { content } of this.state.items) {
      if (content.kind !== 'notice' || content.fades === undefined || this.fading.has(content)) continue
      this.fading.add(content)
      setTimeout(() => {
        // Gone with a reload, or replaced by a newer one with its own time.
        const item = this.state.items.find((each) => each.content === content)
        if (!item) return
        this.state.removeNotice(item.id)
        this.update()
      }, content.fades)
    }
  }

  /** The gateway withdrew a request: answered elsewhere, timed out, or the turn ended. */
  withdraw(this: ChatThread, payload: unknown) {
    const id = str(field(payload, 'id'))
    if (id === undefined) return
    this.liveRequests.delete(id)
    const timedOut = str(field(payload, 'reason')) === 'timeout'
    if (this.withdrawVaultPrompt(id, timedOut)) return
    const approval = this.approvals.find((item) => item.id === id)
    if (approval) {
      this.approvals = this.approvals.filter((item) => item !== approval)
      if (timedOut) this.state.addNotice(`Nobody answered in time, so “${shortCommand(approval)}” didn’t run.`)
    } else if (this.questions.some((item) => item.id === id)) {
      this.questions = this.questions.filter((item) => item.id !== id)
      if (timedOut) this.state.addQuestionTimedOut()
    } else {
      this.withdrawSecret(id, timedOut)
    }
  }

  // MARK: - Alerts

  announce(this: ChatThread, reply: TranscriptItem) {
    if (reply.content.kind !== 'assistant') return
    const { text } = reply.content
    // One that asks you to the Bot's computer needs you.
    if (computerAskIn(this.state.items, false)) this.context.alert({ id: uuid(), kind: 'needsYou', preview: plainMarkdown(text), isComputerAsk: true })
    else this.context.alert({ id: uuid(), kind: 'message', preview: bannerText(text) })
  }

  /** Alerts about the newest reply in `history`, which came in while the page wasn't connected. */
  announceReply(this: ChatThread, history: HistoryMessage[]) {
    const reply = [...history].reverse().find((message) => message.role === 'assistant' && (message.text ?? '').trim() !== '')
    if (reply?.text) this.context.alert({ id: uuid(), kind: 'message', preview: bannerText(reply.text) })
  }

  /** Alerts about what's newly waiting on you, and takes back what no longer is. */
  announceRequests(this: ChatThread) {
    const waiting = [
      ...this.approvals.map((item) => ({ id: item.id, text: waitingAsk(item) })),
      ...this.questions.map((item) => ({ id: item.id, text: item.questions[0] ? plainMarkdown(item.questions[0].text) : 'Has a question' })),
      ...this.secrets.map((item) => ({ id: item.id, text: secretAsk(item) })),
      ...this.vaultPrompts.map((item) => ({ id: item.id, text: 'Needs you for a sign-in' })),
      ...(this.connection ? [{ id: this.connection.request.id, text: connectionAlertText(this.connection.request) }] : [])
    ]
    for (const request of waiting) {
      if (!this.announcedRequests.has(request.id) && !this.isVisible) this.context.alert({ id: request.id, kind: 'needsYou', preview: request.text })
    }
    const ids = new Set(waiting.map((request) => request.id))
    for (const id of this.announcedRequests) if (!ids.has(id)) this.context.alertWithdrawn(id)
    this.announcedRequests = ids
  }
}
