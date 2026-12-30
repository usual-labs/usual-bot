/**
 * `open`, `rejoin`, `attach`, `adoptOpenState`, `openFailed`, `replaceTranscript`, `release` and `detach`.
 * A mixin of `ChatThread`.
 */
import type { GatewayEvent } from '@vendor/hermes/gateway-events'
import { reconnectBackoffDelayMs } from '@vendor/hermes/reconnect-backoff'
import { describeError, errorWords, isTimeout } from '@/gateway/errors'
import type { ReplayCursor } from '@/gateway/hello'
import { catchUpBotChat, type Opened, openBotChat, type RejoinPoint } from '@/model/chat/botChat'
import type { ChatThread } from '@/model/chat/ChatThread'
import { parseChatModel } from '@/model/chat/chatModel'
import { terminalBackendOf } from '@/model/chat/terminalBackend'
import { news } from '@/model/chat/gatewayTurn'
import { parseApproval, parseClarify, parseSecret } from '@/model/chat/prompts'
import { beginReplay, carriedReplyTimes, endReplay } from '@/model/chat/replyTime'
import { keepLiveDetails } from '@/model/chat/threadKept'
import { ThreadState } from '@/model/chat/threadState'
import type { HistoryMessage } from '@/model/chat/transcriptItem'
import { saidSince } from '@/model/sideChats/sideChat'
import { watch } from '@/model/watch/watch'

const present = <T>(value: T | null): value is T => value !== null

/** The link went while a call waited: every chat opens again once it's back. */
function isDisconnected(error: unknown): boolean {
  return error instanceof Error && (error.message === errorWords.disconnected || error.message === errorWords.notConnected)
}

export class ThreadOpening {
  /**
   * Where this chat left off on its last session, when it can catch up from there: the transcript
   * on screen came from that session, and the newest event it took in is known.
   */
  get rejoinPoint(): RejoinPoint | null {
    const thread = this as unknown as ChatThread
    if (thread.lastSessionId === null || thread.seqEpoch === null || !thread.seqKnown || thread.forcesFullOpen) return null
    return { sessionId: thread.lastSessionId, epoch: thread.seqEpoch, sequence: thread.lastSeq }
  }

  /** Where this chat will catch up from when it opens on the next link, for `client.hello`. */
  get replayCursor(): ReplayCursor | null {
    const thread = this as unknown as ChatThread
    const point = thread.phase === 'ready' ? this.rejoinPoint : null
    return point ? { profile: thread.context.profile(), point } : null
  }

  /**
   * Finds or creates the Bot's Bot Chat, loads its history and attaches to its events. Does nothing
   * while attached or already opening. A chat back from a short drop takes in only what it missed
   * (`catchUpBotChat`). One that times out or loses the link while opening keeps what it shows and
   * tries again (`openFailed`).
   */
  openChat(this: ChatThread, knownId: string | null) {
    if (this.sessionId !== null || this.openInFlight) return
    const link = this.context.link()
    if (!link) return
    if (this.phase === 'failed') {
      this.phase = 'loading'
      this.failure = null
    }
    if (this.phase === 'loading' && this.loadingSince === null) this.loadingSince = Date.now()
    if (this.openRetry) clearTimeout(this.openRetry)
    this.openRetry = null
    const point = this.phase === 'ready' ? this.rejoinPoint : null
    const generation = ++this.openGeneration
    this.openInFlight = true
    this.update()
    const current = () => generation === this.openGeneration
    void (async () => {
      let reopen = false
      try {
        if (!current()) return
        const profile = this.context.profile()
        // Anything wrong catching up, the full load below is what the chat did before.
        if (point) {
          const caught = await catchUpBotChat(profile, point, link).catch(() => null)
          if (!current()) return
          if (caught) {
            reopen = !this.rejoin(caught.opened, caught.missed)
            return
          }
        }
        const opened = await openBotChat(profile, knownId, link)
        if (!current()) return
        this.attachOpened(opened)
      } catch (error) {
        if (current()) this.openFailed(error)
      } finally {
        if (current() || reopen) {
          this.openInFlight = false
          this.update()
          this.context.openEnded()
        }
      }
    })()
  }

  /**
   * A slow gateway or a lost link isn't a reason to take the chat away: the one on screen stays, and
   * one still loading keeps loading. Both try again, sooner the first times. Other errors, such as a
   * Bot deleted or a sign-in gone, show with Try Again.
   */
  openFailed(this: ChatThread, error: unknown) {
    const timedOut = isTimeout(error)
    if (!timedOut && !isDisconnected(error)) {
      this.phase = 'failed'
      this.failure = describeError(error)
      this.loadingSince = null
      return
    }
    // A lost link reopens every chat once it's back.
    if (!timedOut) return
    const delay = reconnectBackoffDelayMs(this.openFailures + 3)
    this.openFailures += 1
    this.openRetry = setTimeout(() => {
      this.openRetry = null
      this.context.openEnded()
    }, delay)
  }

  /**
   * Takes the session back after a short drop, keeping the transcript on screen: the snapshot's
   * waiting questions, queue and goal, then the events missed while away and those that came while
   * this attached. Hermes kept every one of them, so the chat ends as if it never left. `false` when
   * it had to let go again to load in full.
   */
  rejoin(this: ChatThread, opened: Opened, missed: GatewayEvent[]): boolean {
    this.sessionId = opened.sessionId
    if (opened.storedId) this.storedSessionId = opened.storedId
    if (opened.storedId) this.context.chatOpened(opened.storedId)
    this.model = parseChatModel(opened.info) ?? this.model
    this.terminalBackend = terminalBackendOf(opened.info) ?? this.terminalBackend
    this.adoptOpenState(opened)
    this.phase = 'ready'
    this.failure = null
    this.loadingSince = null
    this.openFailures = 0
    // Replayed all at once, missed events would time the running reply wrong.
    beginReplay(this.state, missed.length > 0)
    for (const event of [...missed, ...this.context.earlyEvents(opened.sessionId)]) {
      // An event in what was missed let go of the session (a replay gap): the rest isn't this chat's any more.
      if (this.sessionId !== opened.sessionId) break
      if ((event.seq ?? 0) > this.lastSeq) this.apply(event)
    }
    endReplay(this.state)
    if (this.sessionId !== opened.sessionId) return false
    // The replay should have ended a reply that ended while away. If the chat still thinks it runs,
    // its copy is wrong somewhere: loading it in full is right. So it is when the opening's read time
    // came from a read elsewhere since the drop (`opensOnReplayedDates`).
    const stillRunning = this.state.isRunning && !opened.running
    if (stillRunning || this.opensOnReplayedDates(missed)) {
      watch('chat.reload_full', { why: stillRunning ? 'still_running' : 'read_elsewhere' })
      if (this.isVisible) this.markViewed()
      this.forcesFullOpen = true
      this.detach()
      return false
    }
    this.placeLineAfterLoad('catch_up')
    if (this.isVisible) this.markViewed()
    this.forcesFullOpen = false
    // What was written meanwhile goes before this chat's own questions: the gateway answers in order.
    this.flushOutbox()
    this.recoverMissed(true, true)
    this.checkProcesses()
    this.checkHelpers()
    this.update()
    return true
  }

  /** What every attach takes from the gateway's snapshot besides the transcript. */
  adoptOpenState(this: ChatThread, opened: Opened) {
    // The gateway re-sends any question still waiting, so the lists start from its answer.
    this.adoptVaultPrompts(opened.openRequests)
    this.approvals = opened.openRequests.map(parseApproval).filter(present)
    this.questions = opened.openRequests.map(parseClarify).filter(present)
    this.secrets = opened.openRequests.map(parseSecret).filter(present)
    this.adoptConnection(opened.pendingConnection)
    this.goalContinuations = []
    this.isCheckingGoal = false
    this.adoptGoalTurns(opened.queue)
    this.adoptQueue(opened.queue, true)
    void this.loadGoal()
    this.announceRequests()
  }

  attachOpened(this: ChatThread, whole: Opened) {
    const startsAt = this.context.startsAt?.() ?? null
    const opened: Opened = startsAt === null ? whole : { ...whole, history: saidSince(whole.history, startsAt), historyOmitted: false, hasEarlier: false }
    // The same live session with the same event numbering: what a short drop missed can be replayed.
    const epoch = opened.replayEpoch
    const rejoined = opened.sessionId === this.lastSessionId && this.seqEpoch === epoch && this.seqKnown
    if (!rejoined) this.lastSeq = 0
    if (opened.lastSequence !== null && epoch !== null) {
      this.lastSeq = Math.max(this.lastSeq, opened.lastSequence)
      this.seqKnown = true
    } else {
      this.seqKnown = rejoined
    }
    this.elsewhereTurnStart = null
    this.elsewherePrompt = null
    this.sessionId = opened.sessionId
    this.lastSessionId = opened.sessionId
    if (opened.storedId) this.storedSessionId = opened.storedId
    if (opened.storedId) this.context.chatOpened(opened.storedId)
    this.seqEpoch = epoch
    this.model = parseChatModel(opened.info) ?? this.model
    this.terminalBackend = terminalBackendOf(opened.info) ?? this.terminalBackend
    // Another stored session (a fresh chat) starts with no grants. Not the live ID: each attach gets a new one.
    if (opened.storedId) {
      if (opened.storedId !== this.allowedSession) this.allowedInChat = []
      this.allowedSession = opened.storedId
    }
    const earlier = this.state
    const loaded = ThreadState.fromHistory(opened.history, opened.running, opened.inflight, this.backgroundResults, opened.todoState)
    keepLiveDetails(loaded, earlier)
    loaded.keepReplySoFar(earlier)
    loaded.replyTimes = carriedReplyTimes(earlier, loaded.items, loaded.replyTimes)
    this.state = loaded
    this.transcriptLoad += 1
    this.historyOmitted = opened.historyOmitted
    this.hasFullHistory = !opened.historyOmitted
    this.restartEarlier(opened.history, opened.hasEarlier ?? null)
    this.banner = opened.historyOmitted && !this.hasEarlier ? 'Earlier messages are too long to load here.' : null
    const load = this.forcesFullOpen ? 'reload' : 'attach'
    this.forcesFullOpen = false
    this.loadingSince = null
    this.openFailures = 0
    this.adoptOpenState(opened)
    this.placeLineAfterLoad(load)
    if (this.isVisible) {
      this.markViewed()
    } else if (this.lastViewed !== null) {
      const since = this.lastViewed / 1000
      const unreadBefore = this.unreadCount
      const fresh = news(opened.history)
      this.unreadCount = fresh.filter((message) => (message.timestamp ?? 0) > since).length
      // A running turn alerts when it ends; its rows so far may not be the reply. A routine the Bot
      // didn't answer counts, without an alert: routines stay quiet.
      if (this.unreadCount > unreadBefore && !opened.running && fresh[fresh.length - 1]?.role === 'assistant') this.announceReply(fresh)
    } else {
      // First time this app sees the chat: nothing is new here yet. Nobody looked at it, so the
      // gateway isn't told it was read: that would clear it on your other devices.
      this.lastViewed = Date.now()
      this.unreadCount = 0
      this.sidebarChanged()
    }
    this.phase = 'ready'
    this.failure = null
    // What came while the chat attached, after its snapshot: a reply can end then.
    const early = this.context.earlyEvents(opened.sessionId)
    if (opened.lastSequence !== null) {
      beginReplay(this.state, false)
      for (const event of early) if ((event.seq ?? 0) > opened.lastSequence) this.apply(event)
      endReplay(this.state)
    }
    // What was written meanwhile goes before this chat's own questions: the gateway answers in order.
    this.flushOutbox()
    this.recoverMissed(rejoined)
    this.checkProcesses()
    this.checkHelpers()
    this.update()
  }

  /** Shows the gateway's copy of the transcript in place of the one on screen. */
  replaceTranscript(this: ChatThread, whole: HistoryMessage[]) {
    const startsAt = this.context.startsAt?.() ?? null
    const history = startsAt === null ? whole : saidSince(whole, startsAt)
    const earlier = this.state
    const loaded = ThreadState.fromHistory(history, false, null, this.backgroundResults)
    keepLiveDetails(loaded, earlier)
    loaded.replyTimes = carriedReplyTimes(earlier, loaded.items, loaded.replyTimes)
    this.state = loaded
    this.transcriptLoad += 1
    this.restartEarlier(history, startsAt === null ? null : false)
    this.update()
  }

  /**
   * Ends this page's live session for a Bot renamed or deleted on the gateway, and forgets it. Hermes
   * lets one live session hold a chat, so the old one would refuse the chat to the new ID ("open in
   * another Hermes window"). `null` when no session was attached.
   */
  releaseSession(this: ChatThread): Promise<void> | null {
    const session = this.sessionId
    const link = this.context.link()
    this.detachSession()
    if (session === null || !link) return null
    return link.request('session.close', { session_id: session }).then(
      () => undefined,
      () => undefined
    )
  }

  /** Forgets the live session after the socket drops; the transcript stays on screen. The next `open` attaches again. */
  detachSession(this: ChatThread) {
    if (this.sessionId !== null) this.detachedAt = Date.now()
    this.openGeneration++
    this.openInFlight = false
    if (this.openRetry) clearTimeout(this.openRetry)
    this.openRetry = null
    this.recoveryGeneration++
    this.processGeneration++
    if (this.processTimer) clearTimeout(this.processTimer)
    this.processTimer = null
    this.sessionId = null
    this.vaultPrompts = []
    this.approvals = []
    this.questions = []
    this.secrets = []
    this.liveRequests.clear()
    this.update()
  }
}
