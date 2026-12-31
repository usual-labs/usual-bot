/**
 * Everything a chat shows, built from history and then advanced by live gateway events. `items` is
 * replaced, never changed in place, and so is an item that changes, so a view can tell what moved
 * by identity.
 */
import type { GatewayEvent } from '@vendor/hermes/gateway-events'
import { at, bool, field, int, nonBlank, num, str, unwrappingObjectString } from '@/gateway/json'
import { shownArtifacts } from '@/model/artifacts/artifactDirective'
import { type AnsweredApproval, withAnswered } from '@/model/chat/answeredApproval'
import { parseBotAsk, readBotAskResult, botAskToolName, startsTurn } from '@/model/chat/botTalk'
import { readCommand } from '@/model/chat/botCommand'
import { gatewayTurnContent, hiddenKind } from '@/model/chat/gatewayTurn'
import { isFallback, LiveActivity } from '@/model/chat/liveActivity'
import { type MadeArtifact, makeArtifactTool } from '@/model/chat/madeArtifacts'
import { joinPluginUpdates, noticeWords } from '@/model/chat/noticeWords'
import { withLiveReaction, withRowReaction, withStoredRows } from '@/model/chat/liveReaction'
import { pluginCardFromEvent } from '@/model/chat/pluginCard'
import { joinedReply, lastStretch, takesCompletion } from '@/model/chat/replyRepair'
import { finishedReplyTime, keptReplyTimes, type ReplyClock, type ReplyTime, timedEvent } from '@/model/chat/replyTime'
import { isSilenceMarker, shownWhileStreaming, withoutClosingMarker } from '@/model/chat/silence'
import { readSpeech } from '@/model/chat/spokenAudio'
import { finishedSteps, progressText, startedStep, stepFailed, withStep } from '@/model/chat/toolSteps'
import {
  type Content,
  historyDate,
  type HistoryMessage,
  type InflightTurn,
  type Reaction,
  sameContent,
  type StepState,
  type ToolStep,
  type TranscriptItem
} from '@/model/chat/transcriptItem'
import { failureFromComplete, simpleFailure, type TurnFailure } from '@/model/chat/turnFailure'
import { plainPreview } from '@/model/roster/profileRow'

/** A background task's answer, kept apart from the transcript: the gateway's copy of the chat doesn't have it. */
export interface BackgroundResult {
  taskId: string
  task: string
  result: string
  /** ms since 1970. */
  date: number
}

/** What the offline copy keeps of a transcript (Swift's `ThreadState` coding keys). */
export interface CachedState {
  items: TranscriptItem[]
  draft: string
  isRunning: boolean
  nextId: number
  turnStart: number
  /** Finished replies' times by item ID; absent in copies kept before there were any. */
  replyTimes?: Record<number, ReplyTime>
}

export const questionTimedOut = 'Nobody answered the question in time, so the Bot went on without it.'
/** The line under a turn you stopped. */
export const stoppedNotice = 'Stopped'
const replyFailed = 'The reply failed.'

/** Older messages count down from here, so IDs rise down the chat and none is one a view keeps for itself (-1 to -3). */
const beforeEarlier = -1000

export class ThreadState {
  items: readonly TranscriptItem[] = []
  /** Messages from before `items`, read apart (`threadEarlier.ts`), with IDs below zero. What happens in the chat never changes them, so `items` is all it goes by. Not cached. */
  earlier: readonly TranscriptItem[] = []
  private joined: { earlier: ThreadState['earlier']; items: ThreadState['items']; all: ThreadState['items'] } | null = null
  isRunning = false
  /** Whether `draft` has words: cheap to ask for each word that arrives. */
  showsWords = false
  /** What the running turn is doing between messages. */
  live = new LiveActivity()
  /** The hidden prompts in this chat (`hiddenKind`), newest last. Not cached. */
  hiddenPrompts: string[] = []
  private streamed = ''
  private nextId = 0
  /** `items.length` when the current turn started, to tell whether the turn has replied yet. */
  private turnStart = 0
  /** Notices Hermes can replace or take back, by its key. */
  private keyedNotices = new Map<string, number>()
  /** The Bot's reactions to a message that couldn't be told yet, until the turn's end says its row. */
  private waitingReactions: readonly unknown[] = []
  /** Why the last turn ended without a whole reply, while nothing has followed it. Not cached: its actions mean something only on the live chat. */
  failure: TurnFailure | null = null
  /** The running turn's time so far. Not cached: a reload can't follow it. */
  replyClock: ReplyClock | null = null
  /** Events are being caught up on, not arriving live. Not cached. */
  replayingEvents = false
  /** Finished replies' times, by the reply's item ID (`replyTime.ts`). */
  replyTimes: Record<number, ReplyTime> = {}

  /** Everything there is to show, oldest first: `earlier`, then `items`. The same list until one of them changes. */
  get all(): readonly TranscriptItem[] {
    if (this.earlier.length === 0) return this.items
    if (this.joined?.earlier !== this.earlier || this.joined.items !== this.items) this.joined = { earlier: this.earlier, items: this.items, all: [...this.earlier, ...this.items] }
    return this.joined.all
  }

  /** The reply streaming in right now. It becomes an assistant item when the turn moves on or ends. */
  get draft(): string {
    return shownWhileStreaming(this.streamed)
  }

  /** Where the running turn started, in `items`. */
  get turnStartIndex(): number {
    return this.turnStart
  }

  /**
   * A chat's transcript from the gateway's history. `kept`: background tasks' answers, which the
   * history lacks, put back in time order. `todoState`: the to-do list Hermes kept for this chat; it
   * means something only while the turn that made it runs.
   */
  static fromHistory(history: HistoryMessage[], running: boolean, inflight: InflightTurn | null = null, kept: BackgroundResult[] = [], todoState: unknown = null): ThreadState {
    const state = new ThreadState()
    const pending = [...kept].sort((lhs, rhs) => lhs.date - rhs.date)
    for (const message of history) {
      if (message.timestamp !== undefined) {
        while (pending.length > 0 && pending[0].date / 1000 <= message.timestamp) {
          const next = pending.shift()!
          state.append({ kind: 'background', task: next.task, result: next.result }, null, [], next.date)
        }
      }
      switch (message.role) {
        case 'user': {
          state.keepArtifacts()
          const text = nonBlank(message.text)
          if (message.displayKind === hiddenKind && text !== undefined) state.noteHidden(text)
          const content = text === undefined ? null : gatewayTurnContent(text, message.displayKind, message.displayText)
          if (content) state.append(content, message.rowId ?? null, message.reactions, historyDate(message))
          break
        }
        case 'assistant': {
          const text = nonBlank(message.text)
          if (text !== undefined) state.append({ kind: 'assistant', text }, message.rowId ?? null, message.reactions, historyDate(message))
          if (message.interrupted) {
            state.keepArtifacts()
            state.append({ kind: 'notice', text: stoppedNotice }, null, [], historyDate(message))
          }
          break
        }
        case 'tool': {
          const step: ToolStep = { id: message.toolCallId ?? `history-${state.nextId}`, name: message.name ?? 'tool', context: message.context ?? '', state: 'done' }
          readSpeech(step, message.args)
          readCommand(step, message.args)
          // History keeps no tool's result, so a message's receipt isn't known.
          state.addStep(step, message.args, 'done', historyDate(message))
          if (step.name === makeArtifactTool) state.live.artifacts.read(message.args)
          break
        }
      }
    }
    // The running turn's stay with what's live, under the words still to come.
    if (!running) state.keepArtifacts()
    for (const next of pending) state.append({ kind: 'background', task: next.task, result: next.result }, null, [], next.date)
    state.isRunning = running
    state.turnStart = state.items.length
    if (running && inflight) {
      // The running turn's prompt may not be in the stored history yet.
      const user = nonBlank(inflight.user)
      const prompt = user === undefined ? null : gatewayTurnContent(user, inflight.displayKind, inflight.displayText)
      if (prompt && !sameContent(state.items[state.items.length - 1]?.content, prompt)) {
        state.keepArtifacts()
        state.append(prompt)
        state.turnStart = state.items.length
      }
      state.setStreamed(inflight.assistant)
    }
    if (running && todoState !== null && todoState !== undefined) state.live.restoreTodos(todoState)
    return state
  }

  /** Puts older messages before the oldest there is. Returns the items they make. */
  addEarlier(history: HistoryMessage[]): readonly TranscriptItem[] {
    const read = ThreadState.fromHistory(history, false).items
    const first = (this.earlier[0]?.id ?? beforeEarlier) - read.length
    const items = read.map((item, index) => ({ ...item, id: first + index }))
    if (items.length > 0) this.earlier = [...items, ...this.earlier]
    return items
  }

  /** The transcript the offline copy kept. */
  static fromCache(cached: unknown): ThreadState {
    const state = new ThreadState()
    const items = field(cached, 'items')
    if (!Array.isArray(items)) return state
    state.items = joinPluginUpdates((items as TranscriptItem[]).map(readAgain))
    state.isRunning = false
    state.nextId = int(field(cached, 'nextId')) ?? items.reduce((most: number, item) => Math.max(most, (int(field(item, 'id')) ?? 0) + 1), 0)
    state.turnStart = state.items.length
    const times = field(cached, 'replyTimes')
    if (times !== null && typeof times === 'object') state.replyTimes = times as Record<number, ReplyTime>
    return state
  }

  /** A copy, for a view that keeps the old one while this changes. */
  copy(): ThreadState {
    const copy = new ThreadState()
    Object.assign(copy, this)
    copy.keyedNotices = new Map(this.keyedNotices)
    copy.hiddenPrompts = [...this.hiddenPrompts]
    return copy
  }

  /** A hidden prompt: the model reads it and no chat shows it. */
  noteHidden(text: string) {
    this.hiddenPrompts = [...this.hiddenPrompts, text].slice(-20)
  }

  /** The hidden prompts as the roster would preview them: squeezed to one line and cut at 80. */
  get hiddenPreviews(): string[] {
    return this.hiddenPrompts.map((text) => {
      const line = text.split(/\s+/).filter(Boolean).join(' ')
      const scalars = [...line]
      return plainPreview(scalars.length > 80 ? scalars.slice(0, 80).join('') + '...' : line)
    })
  }

  /** Keeps only the last `limit` items, for the offline cache. A running turn is cut off. */
  trimmed(limit: number): CachedState {
    // One that leaves by itself isn't kept: nothing would take it away again.
    const items = this.items.filter(({ content }) => content.kind !== 'notice' || content.fades === undefined).slice(-limit)
    return { items, draft: '', isRunning: false, nextId: this.nextId, turnStart: items.length, replyTimes: keptReplyTimes(this.replyTimes, items) }
  }

  /** The gateway accepted a new turn without a local echo first (a steer that arrived too late). */
  beginTurn() {
    this.failure = null
    this.isRunning = true
    this.turnStart = this.items.length
  }

  /** Shows a message sent while the Bot works. The turn keeps running and reads it as guidance. */
  steerLocally(text: string) {
    this.sealDraft()
    this.append({ kind: 'user', text })
  }

  /** Shows your message right away, before the gateway confirms the turn. */
  sendLocally(text: string) {
    this.failure = null
    this.sealDraft()
    this.append({ kind: 'user', text })
    this.isRunning = true
    this.turnStart = this.items.length
  }

  /** Shows right away what an artifact's page sent, as your own message is: it starts a turn, or follows the one running. Returns the item it made. */
  promptLocally(content: Content): number {
    this.sealDraft()
    this.append(content)
    if (!this.isRunning) this.beginTurn()
    return this.nextId - 1
  }

  /** Puts a turn's message where the turn began, for one sent from another device. Returns the item it made. */
  insertPrompt(message: HistoryMessage, index: number): number | null {
    const text = nonBlank(message.text)
    if (index > this.items.length || text === undefined) return null
    const content = gatewayTurnContent(text, message.displayKind, message.displayText)
    if (!content) return null
    const item: TranscriptItem = { id: this.nextId++, content, rowId: message.rowId ?? null, reactions: message.reactions, date: historyDate(message) ?? Date.now() }
    this.items = [...this.items.slice(0, index), item, ...this.items.slice(index)]
    if (index <= this.turnStart) this.turnStart += 1
    return item.id
  }

  /** Swaps a message shown from the gateway's queue for its stored row. Gone when the row turns out to be one no chat shows. */
  replacePrompt(itemId: number, message: HistoryMessage) {
    const index = this.items.findIndex((item) => item.id === itemId)
    if (index < 0) return
    this.items = this.items.filter((_, at) => at !== index)
    if (index < this.turnStart) this.turnStart -= 1
    this.insertPrompt(message, index)
  }

  /** Shows a command you ran that answers with output instead of a turn. */
  showCommand(text: string) {
    this.sealDraft()
    this.append({ kind: 'user', text })
  }

  /** Drops `itemId` and everything after it: what an undo removed, when the gateway's copy can't be fetched. */
  rewind(itemId: number) {
    const index = this.items.findIndex((item) => item.id === itemId)
    if (index < 0) return
    this.items = this.items.slice(0, index)
    this.failure = null
    this.setStreamed('')
    this.isRunning = false
    this.live.endTurn()
    this.replyClock = null
    this.replyTimes = keptReplyTimes(this.replyTimes, this.items)
    this.turnStart = this.items.length
  }

  /** A background task's answer joins the conversation without touching a running turn. */
  addBackgroundResult(task: string, result: string) {
    this.sealDraft()
    this.append({ kind: 'background', task, result })
  }

  addOutput(text: string) {
    this.sealDraft()
    this.append({ kind: 'output', text })
  }

  /** `detail` goes behind the notice's Show More. */
  addNotice(text: string, detail?: string) {
    this.sealDraft()
    this.append({ kind: 'notice', text, ...(detail === undefined ? {} : { detail }) })
  }

  /**
   * The line for a call that came up and lasted `seconds`, in at once. While a turn runs it goes
   * before the turn's rows, after your words: it can't cut the reply in two, and its draft isn't
   * sealed, as a notice's is.
   */
  addVoiceCall(seconds: number) {
    this.append({ kind: 'voiceCall', seconds })
    if (!this.isRunning) {
      this.turnStart = this.items.length
      return
    }
    const at = Math.min(this.turnStart, this.items.length - 1)
    const line = this.items[this.items.length - 1]
    this.items = [...this.items.slice(0, at), line, ...this.items.slice(at, -1)]
    this.turnStart = at + 1
  }

  /** After a full load, keeps the start of the running reply that `earlier` held (`joinedReply`). */
  keepReplySoFar(earlier: ThreadState) {
    if (this.isRunning) this.setStreamed(joinedReply(earlier.draft, this.draft))
  }

  /** The reply running now has said it left the chat's model for a fallback (`isFallback`). Ends with the reply. */
  get isReplyingOnFallback(): boolean {
    return this.isRunning && this.turnItems.some((item) => item.content.kind === 'notice' && isFallback({ text: item.content.text }))
  }

  /** Adds an answer to this turn's approvals line (`AnsweredApproval`), or starts one. */
  addAnswered(answer: AnsweredApproval) {
    this.sealDraft()
    const items = withAnswered(this.items, answer, this.isRunning ? this.turnStart : 0)
    if (items) this.items = items
    else this.append({ kind: 'approvals', answers: [answer] })
  }

  /** The failure card was dismissed or acted on. */
  clearFailure() {
    this.failure = null
  }

  endTurnLocally() {
    this.sealDraft()
    this.keepArtifacts()
    this.keepProgress()
    this.finishSteps('failed')
    this.isRunning = false
    this.live.endTurn()
    this.replyClock = null
  }

  /** Applies one gateway event for this chat's session, arrived `now`. Unknown events are ignored. */
  apply(event: GatewayEvent, now = Date.now()) {
    const payload: unknown = event.payload
    const type: string = event.type
    this.replyClock = timedEvent(this.replyClock, event, now, this.isRunning, this.replayingEvents)
    switch (type) {
      case 'message.start': {
        // A turn Hermes started itself may say why, for a viewer that didn't submit it.
        const kind = str(field(payload, 'display_kind'))
        const title = nonBlank(str(field(payload, 'display_text')))
        const text = nonBlank(str(field(payload, 'text')))
        const content = kind !== undefined && title !== undefined && text !== undefined ? gatewayTurnContent(text, kind, title) : null
        if (content) {
          this.sealDraft()
          this.append(content)
        }
        if (!this.isRunning) this.turnStart = this.items.length
        this.isRunning = true
        this.failure = null
        break
      }
      case 'message.delta': {
        const text = str(field(payload, 'text'))
        if (text !== undefined) this.setStreamed(this.streamed + text)
        break
      }
      case 'message.interim': {
        this.sealDraft()
        const text = nonBlank(str(field(payload, 'text')))
        if (bool(field(payload, 'already_streamed')) !== true && text !== undefined) this.append({ kind: 'assistant', text })
        break
      }
      case 'tool.start': {
        this.sealDraft()
        this.addStep(startedStep(payload, `tool-${this.nextId}`), field(payload, 'args'))
        this.applyLive(event)
        break
      }
      case 'tool.progress':
        this.updateStep(payload)
        break
      case 'tool.complete':
        this.completeStep(payload)
        this.applyLive(event)
        break
      case 'message.complete': {
        const began = this.turnStart
        this.complete(payload)
        this.finishReplyTime(began, now)
        this.storeRows(began, payload)
        break
      }
      case 'error': {
        const message = nonBlank(str(field(payload, 'message')))
        if (message !== undefined) this.addNotice(message)
        break
      }
      case 'notification.show':
        this.show(payload)
        break
      case 'notification.clear':
        this.clearNotice(payload)
        break
      case 'plugin.card': {
        // Never a turn: Hermes writes it between them, so it changes nothing about the running one.
        const card = pluginCardFromEvent(payload)
        if (card) this.append(card)
        break
      }
      case 'message.reaction': {
        // By its row first: an older message's isn't one for the newest message without a row.
        const earlier = withRowReaction(this.earlier, payload)
        const items = earlier ? null : withLiveReaction(this.items, payload)
        if (earlier) this.earlier = earlier
        if (items) this.items = items
        if (!earlier && !items) this.waitingReactions = [...this.waitingReactions, payload]
        break
      }
      default: {
        const text = nonBlank(str(field(payload, 'text')))
        if (type === 'status.update' && isFallback(payload) && text !== undefined) this.append({ kind: 'notice', text })
        this.applyLive(event)
      }
    }
  }

  /**
   * Hermes can send a helper to the background and end the turn, so helpers are followed with no
   * turn running; then one that finishes has nothing left to show. All else needs a turn.
   */
  private applyLive(event: GatewayEvent) {
    if (event.type.startsWith('subagent.')) {
      this.live.apply(event)
      if (!this.isRunning) this.live.dropFinishedHelpers()
    } else if (this.isRunning) {
      this.live.apply(event)
    }
  }

  // MARK: - Notices from Hermes

  /** Hermes's own notices sit above a streaming reply, so they don't split it in two. */
  private show(payload: unknown) {
    const text = nonBlank(str(field(payload, 'text')))
    if (text === undefined) return
    const detail = nonBlank(str(field(payload, 'detail')))
    const fades = str(field(payload, 'kind')) === 'ttl' ? num(field(payload, 'ttl_ms')) : undefined
    const content: Content = { kind: 'notice', text, ...(detail === undefined ? {} : { detail }), ...(fades === undefined || fades <= 0 ? {} : { fades }) }
    const key = str(field(payload, 'key'))
    const id = key === undefined ? undefined : this.keyedNotices.get(key)
    const index = id === undefined ? -1 : this.items.findIndex((item) => item.id === id)
    if (index >= 0) {
      this.replaceItem(index, { ...this.items[index], content })
      return
    }
    this.append(content)
    if (key !== undefined) this.keyedNotices.set(key, this.nextId - 1)
    // Joined to an earlier one, the new item goes: it's the newest, so nothing before it moves.
    this.items = joinPluginUpdates(this.items)
  }

  private clearNotice(payload: unknown) {
    const key = str(field(payload, 'key'))
    const id = key === undefined ? undefined : this.keyedNotices.get(key)
    if (key === undefined || id === undefined) return
    this.keyedNotices.delete(key)
    this.removeLine(id)
  }

  /** Takes a line away: a notice Hermes took back or whose time is up (`fades`), or what a page sent that didn't go. */
  removeLine(id: number) {
    const index = this.items.findIndex((item) => item.id === id)
    if (index < 0) return
    this.items = this.items.filter((_, at) => at !== index)
    if (index < this.turnStart) this.turnStart -= 1
  }

  // MARK: - Turn handling

  private complete(payload: unknown) {
    const status = str(field(payload, 'status')) ?? 'complete'
    const text = nonBlank(str(field(payload, 'text')))
    const failed = status === 'error' || status === 'failed'
    this.failure = null
    if (failed) {
      // Hermes says when `text` is the reply so far (`partial`), kept so Carry On can go on from it;
      // otherwise it's Hermes's account of the failure, and what streamed is a fragment.
      const partial = bool(field(payload, 'partial')) === true
      if (partial && this.streamed !== '') this.sealDraft()
      else if (partial && text !== undefined && !this.turnHasReply) {
        this.setStreamed('')
        this.append({ kind: 'assistant', text })
      } else this.setStreamed('')
      const error = nonBlank(str(field(payload, 'error')))
      const said = (partial ? error : (text ?? error)) ?? replyFailed
      const words = noticeWords({ text: said })
      this.keepArtifacts()
      // The failure card stands in for it, then the notice is all that's left: a long error goes behind it.
      this.append(words.more ? { kind: 'notice', text: replyFailed, detail: said } : { kind: 'notice', text: said })
      this.failure = failureFromComplete(payload, this.nextId - 1)
    } else if (this.streamed !== '') {
      // A reconnect can leave only the tail of what streamed: Hermes's `text` is the last stretch.
      if (status === 'complete' && text !== undefined) this.setStreamed(lastStretch(this.streamed, text, this.turnItems))
      this.sealDraft()
    } else if (text !== undefined && takesCompletion(text, status, this.turnItems)) {
      // Providers that don't stream send the whole reply here. After a reconnect the last stretch
      // may also arrive only here, with earlier lines already sealed.
      this.append({ kind: 'assistant', text })
    }
    this.keepArtifacts()
    this.keepProgress()
    if (status === 'interrupted') {
      // Carry On only once it said something, and not when whoever stopped it goes on with it themselves (`paused`).
      const saidSomething = this.turnHasReply
      this.append({ kind: 'notice', text: stoppedNotice })
      if (saidSomething && bool(field(payload, 'paused')) !== true) this.failure = simpleFailure(this.nextId - 1, { kind: 'stopped' })
    } else if (status === 'partial') {
      this.append({ kind: 'notice', text: 'The reply may be incomplete.' })
      this.failure = simpleFailure(this.nextId - 1, { kind: 'cutOff' })
    }
    this.finishSteps(status === 'complete' ? 'done' : 'failed')
    this.isRunning = false
    // Stop ends the reply, not helpers working in the background: Hermes stops only the turn's own,
    // and says so for each (`helpersAfterStop`).
    this.live.endTurn(status === 'complete' || status === 'interrupted')
    this.turnStart = this.items.length
  }

  /** The turn that began at item `start` ended: its newest reply takes the turn's time. */
  private finishReplyTime(start: number, now: number) {
    const time = finishedReplyTime(this.replyClock, now)
    this.replyClock = null
    const reply = this.items.slice(Math.min(start, this.items.length)).findLast((item) => item.content.kind === 'assistant')
    if (time && reply) this.replyTimes = { ...this.replyTimes, [reply.id]: time }
  }

  /** The turn that began at item `start` ended: your messages take their rows, and reactions that waited for one show. */
  private storeRows(start: number, payload: unknown) {
    this.items = withStoredRows(this.items, start, payload) ?? this.items
    for (const reaction of this.waitingReactions) this.items = withRowReaction(this.items, reaction) ?? this.items
    this.waitingReactions = []
  }

  private get turnItems(): readonly TranscriptItem[] {
    return this.items.slice(Math.min(this.turnStart, this.items.length))
  }

  private get turnHasReply(): boolean {
    return this.turnItems.some((item) => item.content.kind === 'assistant')
  }

  /** What the running turn has made or changed, for cards under what it's saying: not those its words show already. */
  get madeArtifacts(): readonly MadeArtifact[] {
    const { list } = this.live.artifacts
    if (list.length === 0) return list
    const shown = this.artifactsInWords
    return shown.size === 0 ? list : list.filter((made) => !shown.has(made.id))
  }

  /** The cards the newest turn's own words show, those still arriving included. */
  private get artifactsInWords(): ReadonlySet<string> {
    const said = this.items.slice(this.items.findLastIndex(startsTurn) + 1)
    return new Set([...said.flatMap(({ content }) => (content.kind === 'assistant' ? shownArtifacts(content.text) : [])), ...shownArtifacts(this.streamed)])
  }

  /** The cards of what the turn made, under its last words and as old as they are. */
  private keepArtifacts() {
    if (this.live.artifacts.list.length === 0) return
    const cards = this.live.artifacts.take(this.artifactsInWords)
    const date = this.items[this.items.length - 1]?.date ?? null
    for (const card of cards) this.append(card, null, [], date)
  }

  /** The turn's to-do list and the helpers that finished, kept in the transcript. Helpers still running stay live. */
  private keepProgress() {
    const todos = this.live.countedTodos
    const helpers = this.live.helpers.filter((helper) => helper.status !== 'running')
    if (todos.length > 0 || helpers.length > 0) this.append({ kind: 'progress', todos, helpers })
  }

  private sealDraft() {
    if (nonBlank(this.streamed) !== undefined) this.append({ kind: 'assistant', text: this.streamed })
    this.setStreamed('')
  }

  private setStreamed(text: string) {
    this.streamed = text
    // Words that show stay shown as more come, so `draft`, which reads the whole reply, is checked only until they do.
    this.showsWords = text === '' ? false : this.showsWords || this.draft !== ''
  }

  /** Anything that isn't from history is happening now. */
  append(content: Content, rowId: number | null = null, reactions: Reaction[] = [], date: number | null = Date.now()) {
    let shown = content
    if (shown.kind === 'assistant') {
      // A Bot choosing not to reply leaves no bubble, live or from history.
      if (isSilenceMarker(shown.text)) return
      shown = { kind: 'assistant', text: withoutClosingMarker(shown.text) }
    }
    this.items = [...this.items, { id: this.nextId, content: shown, rowId, reactions, date }]
    this.nextId += 1
  }

  /** Shows a message's reactions; `rowId` fills in the store row of a message that arrived live. */
  setReactions(reactions: Reaction[], itemId: number, rowId: number | null = null) {
    const change = (item: TranscriptItem) => (item.id === itemId ? { ...item, reactions, rowId: rowId ?? item.rowId } : item)
    if (itemId < 0) this.earlier = this.earlier.map(change)
    else if (this.items.some((item) => item.id === itemId)) this.items = this.items.map(change)
  }

  private replaceItem(index: number, item: TranscriptItem) {
    this.items = this.items.map((existing, at) => (at === index ? item : existing))
  }

  // MARK: - Tool steps

  /** Consecutive tool calls join the activity item right before them. A message to other Bots is a line of its own. */
  private addStep(step: ToolStep, args: unknown = undefined, state: StepState = 'running', date: number | null = Date.now()) {
    if (step.name === botAskToolName) {
      const ask = parseBotAsk(step.id, args)
      if (ask) {
        this.append({ kind: 'botAsk', ask: { ...ask, state } }, null, [], date)
        return
      }
    }
    const last = this.items[this.items.length - 1]
    if (last?.content.kind === 'activity') {
      this.replaceItem(this.items.length - 1, { ...last, content: { kind: 'activity', steps: [...last.content.steps, step] } })
    } else {
      this.append({ kind: 'activity', steps: [step] }, null, [], date)
    }
  }

  private updateStep(payload: unknown) {
    const progress = progressText(payload)
    this.withStep(payload, (step) => (step.progress = progress))
  }

  private completeStep(payload: unknown) {
    const id = str(field(payload, 'tool_id'))
    if (id !== undefined) {
      for (let index = this.items.length - 1; index >= 0; index--) {
        const content = this.items[index].content
        if (content.kind === 'botAsk' && content.ask.id === id) {
          this.replaceItem(index, { ...this.items[index], content: { kind: 'botAsk', ask: readBotAskResult(content.ask, field(payload, 'result')) } })
          return
        }
      }
    }
    let timedOut = false
    const result = unwrappingObjectString(field(payload, 'result'))
    this.withStep(payload, (step) => {
      // The Webapp's `clarify.settled` doesn't say why, but the question's own result does.
      timedOut = step.name === 'clarify' && str(at(payload, 'result', 'outcome')) === 'timed_out'
      const failed = stepFailed(result)
      step.state = failed ? 'failed' : 'done'
      step.summary = nonBlank(str(field(payload, 'summary')))
      step.progress = undefined
      const seconds = num(field(payload, 'duration_s'))
      if (seconds !== undefined) step.duration = seconds
      if (!failed) readSpeech(step, field(payload, 'args'), result)
      readCommand(step, field(payload, 'args'), result ?? null)
    })
    if (timedOut) this.addQuestionTimedOut()
  }

  /** Changes every tool step shown, for `keepLiveDetails`. An activity none of whose steps changed stays the same item. */
  changeSteps(change: (step: ToolStep) => ToolStep) {
    this.items = this.items.map((item) => {
      if (item.content.kind !== 'activity') return item
      const before = item.content.steps
      const steps = before.map(change)
      return steps.every((step, at) => step === before[at]) ? item : { ...item, content: { kind: 'activity', steps } }
    })
  }

  /** Puts a notice right after `itemId`, for `keepLiveDetails`. */
  insertNotice(text: string, itemId: number) {
    this.insert({ kind: 'notice', text }, itemId)
  }

  /** Puts `content` right after `itemId`, dated as it by default; nothing if it isn't there. */
  insert(content: Content, itemId: number, date?: number | null) {
    const index = this.items.findIndex((item) => item.id === itemId)
    if (index < 0) return
    const added: TranscriptItem = { id: this.nextId++, content, rowId: null, reactions: [], date: date ?? this.items[index].date }
    this.items = [...this.items.slice(0, index + 1), added, ...this.items.slice(index + 1)]
    if (index < this.turnStart) this.turnStart += 1
  }

  /** Once, whether the withdrawn card or the question's result said it first. */
  addQuestionTimedOut() {
    const last = this.items[this.items.length - 1]?.content
    if (!(last?.kind === 'notice' && last.text === questionTimedOut)) this.addNotice(questionTimedOut)
  }

  private withStep(payload: unknown, change: (step: ToolStep) => void) {
    const items = withStep(this.items, payload, change)
    if (items) this.items = items
  }

  /** When a turn ends, no step can still be running. */
  private finishSteps(state: StepState) {
    this.items = finishedSteps(this.items, state)
  }
}

/**
 * A row cached as your message may be one only its wording tells apart, read before this app knew
 * it: a message sent while the Bot worked, still wrapped for the model, or a notice that lost its
 * kind in a compaction (`gatewayTurnContent`).
 */
function readAgain(item: TranscriptItem): TranscriptItem {
  if (item.content.kind !== 'user') return item
  const content = gatewayTurnContent(item.content.text, null, null)
  return content && !sameContent(content, item.content) ? { ...item, content } : item
}
