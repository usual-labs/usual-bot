/** A mixin of `ChatThread`. */
import type { GatewayEvent } from '@vendor/hermes/gateway-events'
import { describeError } from '@/gateway/errors'
import { field, int, nonBlank, rows, str, uuid } from '@/gateway/json'
import { gatewayHTTP } from '@/gateway/http'
import { readPagePrompt } from '@/model/artifacts/pagePrompt'
import { bannerText } from '@/model/chat/notificationBanner'
import { splitAttachments } from '@/model/chat/attachment'
import { parseProcesses, sameProcesses } from '@/model/chat/backgroundProcess'
import type { ChatThread } from '@/model/chat/ChatThread'
import { news } from '@/model/chat/gatewayTurn'
import { widgetPrefix } from '@/model/chat/queuedMessage'
import { shortened } from '@/model/chat/prompts'
import { plainProcessFailure } from '@/model/chat/resultReports'
import { parseHistory } from '@/model/chat/transcriptItem'

/** How often a background task that may have finished out of sight is looked up, and running processes listed. */
export const backgroundCheckMs = 20_000
export const processCheckMs = 20_000

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export class ThreadSideWork {
  // MARK: - Side questions (`/btw`)

  /** Asks `text` on the side. Works while the Bot replies, too. */
  askOnTheSide(this: ChatThread, raw: string) {
    const text = raw.trim()
    const sessionId = this.sessionId
    const link = this.context.link()
    if (!this.canSend || text === '' || sessionId === null || !link) return
    const localId = `local-${uuid()}`
    this.sideQuestions = [...this.sideQuestions, { id: localId, question: text, answer: { kind: 'waiting' } }]
    this.update()
    void link.request('prompt.btw', { session_id: sessionId, text }).then(
      (result) => {
        const taskId = str(field(result, 'task_id'))
        if (taskId === undefined) return
        this.sideQuestions = this.sideQuestions.map((question) => (question.id === localId ? { ...question, id: taskId } : question))
        this.update()
      },
      (error) => {
        this.sideQuestions = this.sideQuestions.map((question) => (question.id === localId ? { ...question, answer: { kind: 'failed', reason: describeError(error) } } : question))
        this.update()
      }
    )
  }

  dismissSideQuestion(this: ChatThread, id: string) {
    this.sideQuestions = this.sideQuestions.filter((question) => question.id !== id)
    this.update()
  }

  /** `btw.complete`: the answer, or `error: …` when the side Bot failed. */
  receiveSideAnswer(this: ChatThread, payload: unknown) {
    const text = (str(field(payload, 'text')) ?? '').trim()
    const answer = text.startsWith('error: ') ? ({ kind: 'failed', reason: text.slice('error: '.length) } as const) : ({ kind: 'answered', text: text || 'No answer.' } as const)
    const taskId = str(field(payload, 'task_id')) ?? ''
    const question = str(field(payload, 'question')) ?? ''
    if (this.sideQuestions.some((item) => item.id === taskId)) {
      this.sideQuestions = this.sideQuestions.map((item) => (item.id === taskId ? { ...item, answer } : item))
      return
    }
    const waiting = this.sideQuestions.find((item) => item.id.startsWith('local-') && item.question === question && item.answer.kind === 'waiting')
    if (waiting) {
      // The answer beat the reply that carried its task ID.
      this.sideQuestions = this.sideQuestions.map((item) => (item === waiting ? { ...item, id: taskId, answer } : item))
    } else if (question !== '') {
      // Asked from another app attached to this chat.
      this.sideQuestions = [...this.sideQuestions, { id: taskId, question, answer }]
    }
  }

  // MARK: - Background tasks (`/bg`)

  /** Starts `text` on a fresh Bot in the background. Works while the Bot replies, too. */
  runInBackground(this: ChatThread, raw: string) {
    const text = raw.trim()
    const sessionId = this.sessionId
    const link = this.context.link()
    if (!this.canSend || text === '' || sessionId === null || !link) return
    const localId = `local-${uuid()}`
    this.backgroundTasks = [...this.backgroundTasks, { id: localId, task: text }]
    this.update()
    void link.request('prompt.background', { session_id: sessionId, text }).then(
      (result) => {
        const taskId = str(field(result, 'task_id'))
        if (taskId === undefined) return
        this.backgroundTasks = this.backgroundTasks.map((task) => (task.id === localId ? { ...task, id: taskId } : task))
        this.update()
      },
      (error) => {
        this.backgroundTasks = this.backgroundTasks.filter((task) => task.id !== localId)
        this.notice('Couldn’t start the background task', `${text}\n\n${describeError(error)}`)
      }
    )
  }

  /** `background.complete`: the result joins the chat, or `error: …` becomes a notice. */
  receiveBackgroundResult(this: ChatThread, payload: unknown) {
    const taskId = str(field(payload, 'task_id')) ?? ''
    // Delivered twice (live, then from its stored session or a replay): once is enough.
    if (taskId !== '' && this.backgroundResults.some((result) => result.taskId === taskId)) return
    const text = (str(field(payload, 'text')) ?? '').trim()
    // The result can beat the reply that carried its task ID; it then belongs to the oldest task still waiting for one.
    let index = this.backgroundTasks.findIndex((task) => task.id === taskId)
    if (index < 0) index = this.backgroundTasks.findIndex((task) => task.id.startsWith('local-'))
    const task = index < 0 ? 'A background task' : this.backgroundTasks[index].task
    if (index >= 0) this.backgroundTasks = this.backgroundTasks.filter((_, at) => at !== index)
    const finished = (preview: string) => this.context.alert({ id: uuid(), kind: 'taskFinished', subtitle: task, preview: bannerText(preview) })
    if (text.startsWith('error: ')) {
      const reason = text.slice('error: '.length)
      this.state.addNotice(plainProcessFailure, `${task}\n\n${reason}`)
      return finished(reason)
    }
    const result = text || 'It finished without an answer.'
    this.state.addBackgroundResult(task, result)
    this.backgroundResults = [...this.backgroundResults, { taskId, task, result, date: Date.now() }].slice(-50)
    if (this.isVisible) {
      if (!this.isMarkedUnread) this.context.wasRead()
    } else {
      this.unreadCount += 1
    }
    finished(result)
  }

  // MARK: - Processes

  /**
   * Background processes the Bot started from this chat keep it working after its reply ends. Hermes
   * lists a live session's own with `process.list`; nothing announces one starting or ending, so the
   * list is read when the chat attaches and after each reply, and again while any still run.
   */
  checkProcesses(this: ChatThread) {
    if (this.processTimer) clearTimeout(this.processTimer)
    this.processTimer = null
    const generation = ++this.processGeneration
    const sessionId = this.sessionId
    const link = this.context.link()
    if (sessionId === null || !link) return
    void (async () => {
      // A gateway without the call refuses it; nothing then counts as running.
      const result = await link.request('process.list', { session_id: sessionId }).catch(() => undefined)
      if (result === undefined || generation !== this.processGeneration || this.sessionId !== sessionId) return
      this.adoptProcesses(field(result, 'processes'))
      if (this.runningProcesses.length === 0) return
      this.processTimer = setTimeout(() => {
        if (generation === this.processGeneration) this.checkProcesses()
      }, processCheckMs)
    })()
  }

  adoptProcesses(this: ChatThread, processes: unknown) {
    const running = parseProcesses(processes, this.runningProcesses)
    if (sameProcesses(running, this.runningProcesses)) return
    this.runningProcesses = running
    this.update()
  }

  /**
   * Stops one of this chat's background processes. Hermes then tells the Bot it was terminated, as
   * it does for any process that ends, so the Bot knows and the chat gets the line saying it stopped.
   */
  stopProcess(this: ChatThread, id: string) {
    if (this.stoppingProcesses.has(id) || !this.runningProcesses.some((item) => item.id === id)) return
    if (this.isDemo) {
      this.runningProcesses = this.runningProcesses.filter((item) => item.id !== id)
      return this.notice('You stopped the background task')
    }
    const sessionId = this.sessionId
    const link = this.context.link()
    if (sessionId === null || !link) return
    this.stoppingProcesses = new Set([...this.stoppingProcesses, id])
    this.update()
    void link
      .request('process.kill', { session_id: sessionId, process_id: id })
      .catch((error: unknown) => this.notice(`Couldn’t stop the background task: ${describeError(error)}`))
      .finally(() => {
        this.stoppingProcesses = new Set([...this.stoppingProcesses].filter((item) => item !== id))
        this.update()
        this.checkProcesses()
      })
  }

  // MARK: - Recovery

  /**
   * After the chat attaches again: replays what a short drop missed, else tells side questions their
   * answer is gone (Hermes doesn't keep them), then looks up background tasks still waiting in their
   * stored sessions until they're answered. `replayed`: the chat caught up from the replay already.
   */
  recoverMissed(this: ChatThread, rejoined: boolean, replayed = false) {
    const generation = ++this.recoveryGeneration
    // Only what's waiting now can be lost: the chat already takes new questions and tasks.
    const unanswered = new Set([...this.sideQuestions.filter((question) => question.answer.kind === 'waiting').map((question) => question.id), ...this.backgroundTasks.map((task) => task.id)])
    void (async () => {
      if (!replayed && !(rejoined ? await this.replayMissed() : false)) {
        if (generation !== this.recoveryGeneration) return
        this.loseUnansweredWork(unanswered)
      }
      await this.checkBackgroundTasks(generation)
    })()
  }

  /**
   * Another device's message reaches this one only as a turn starting, without its words. The
   * gateway's queue lists them as soon as the turn starts, but not their images: so the words show
   * now, and the stored row replaces them once the turn ends (`finishTurnElsewhere`). Turns Hermes
   * starts itself (routines, goals, other Bots' messages, under IDs `["producer",…]` and `bot:…`) wait
   * for the stored row, which says what they were. A widget's prompt (`widget-…`) shows nowhere, but what
   * an artifact's page sent does (`pagePrompt.ts`).
   */
  showTurnElsewhere(this: ChatThread, info: unknown) {
    const start = this.elsewhereTurnStart
    const pending = field(info, 'pending')
    if (start === null || this.elsewherePrompt !== null || !Array.isArray(pending)) return
    const row = pending.find((candidate) => field(candidate, 'status') === 'started' && field(candidate, 'steering') !== true)
    const id = str(field(row, 'input_id'))
    const text = nonBlank(str(field(row, 'text')))
    if (id === undefined || ['[', 'bot:'].some((prefix) => id.startsWith(prefix))) return
    if (this.sentDirectly.has(id) || this.queue.some((item) => item.id === id)) return
    if (id.startsWith(widgetPrefix) && !readPagePrompt(text ?? '')) {
      // Hermes lists no hidden row, so looking this one up would find your message before it.
      this.elsewhereTurnStart = null
      return
    }
    if (text === undefined || this.state.hiddenPrompts.includes(text)) return
    const itemId = this.state.insertPrompt({ role: 'user', text, displayKind: str(field(row, 'display_kind')), displayText: str(field(row, 'display_text')), reactions: [] }, start)
    if (itemId !== null) this.elsewherePrompt = { itemId, text }
  }

  /**
   * Looks up another device's message once its turn is stored, as Hermes's own app does. Only it is
   * put in: reloading would take you from what you're reading. A turn that failed or was stopped may
   * not be stored, so its row is taken only if it's the message shown already.
   */
  finishTurnElsewhere(this: ChatThread, payload: unknown) {
    const index = this.elsewhereTurnStart
    if (index === null) return
    this.elsewhereTurnStart = null
    const shown = this.elsewherePrompt
    this.elsewherePrompt = null
    const finished = (str(field(payload, 'status')) ?? 'complete') === 'complete'
    const sessionId = this.sessionId
    const link = this.context.link()
    if (!(finished || shown !== null) || sessionId === null || !link) return
    const load = this.transcriptLoad
    void (async () => {
      const result = await link.request('session.history', { session_id: sessionId }).catch(() => null)
      const list = field(result, 'messages')
      if (this.transcriptLoad !== load || !Array.isArray(list)) return
      const history = parseHistory(list)
      // Before the reply: you may already have sent the next message from here.
      const reply = history.map((message) => message.role).lastIndexOf('assistant')
      // A page's turn that only changed its data may have no reply of its own: the one found is the turn before's.
      const unanswered = history.slice(Math.max(reply, 0)).findLast((message) => message.role === 'user' && readPagePrompt(message.text ?? '') !== null)
      if (unanswered) {
        if (!shown) this.state.insertPrompt(unanswered, index)
        return this.update()
      }
      const promptIndex = reply < 0 ? -1 : history.slice(0, reply).map((message) => message.role).lastIndexOf('user')
      if (promptIndex < 0) return
      const prompt = history[promptIndex]
      if (shown) {
        // The same message, or the one shown stays: what you wrote, files and images aside.
        const words = (text: string) => splitAttachments(text).text.trim()
        if (words(prompt.text ?? '') !== words(shown.text)) return
        this.state.replacePrompt(shown.itemId, prompt)
        return this.update()
      }
      this.state.insertPrompt(prompt, index)
      // A routine the Bot chose not to answer brings no reply to count, so it counts itself.
      if (!this.isVisible && news(history.slice(promptIndex))[0] === prompt) this.unreadCount += 1
      this.update()
    })()
  }

  /** Side answers and background results sent while this page was away. `false` when the gateway couldn't replay (restarted, or too much happened since). */
  async replayMissed(this: ChatThread): Promise<boolean> {
    const sessionId = this.sessionId
    const link = this.context.link()
    if (sessionId === null || !link) return false
    const result = await link.request('session.events.since', { session_id: sessionId, last_seen: this.lastSeq }).catch(() => null)
    if (result === null || field(result, 'truncated') === true || str(field(result, 'epoch')) !== (this.seqEpoch ?? undefined)) return false
    const frames = field(result, 'events')
    if (!Array.isArray(frames)) return false
    for (const frame of frames) {
      const type = str(field(frame, 'type'))
      if (type !== 'btw.complete' && type !== 'background.complete') continue
      this.apply({ type, session_id: sessionId, seq: int(field(frame, 'seq')), payload: field(frame, 'payload') ?? {} } as GatewayEvent)
    }
    return true
  }

  /** Answers that can't arrive any more: they were meant for a session that's gone. */
  loseUnansweredWork(this: ChatThread, unanswered: Set<string>) {
    this.sideQuestions = this.sideQuestions.map((question) =>
      question.answer.kind === 'waiting' && unanswered.has(question.id) ? { ...question, answer: { kind: 'failed', reason: 'The answer was lost while Usual Bot was offline. Ask again.' } } : question
    )
    // A task the gateway never confirmed may not have started at all.
    const lost = this.backgroundTasks.filter((task) => task.id.startsWith('local-') && unanswered.has(task.id))
    for (const task of lost) this.state.addNotice(`Usual Bot went offline as “${shortened(task.task)}” started. If no answer comes, start it again.`)
    this.backgroundTasks = this.backgroundTasks.filter((task) => !lost.includes(task))
    this.update()
  }

  /** Looks up each waiting background task's stored session until it has an answer. */
  async checkBackgroundTasks(this: ChatThread, generation: number) {
    while (generation === this.recoveryGeneration && this.isAttached) {
      const waiting = this.backgroundTasks.filter((task) => !task.id.startsWith('local-'))
      if (waiting.length === 0) return
      for (const task of waiting) {
        const answer = await this.storedAnswer(task.id)
        if (answer !== null && generation === this.recoveryGeneration) {
          this.receiveBackgroundResult({ task_id: task.id, text: answer })
          this.update()
        }
      }
      await sleep(backgroundCheckMs)
    }
  }

  /**
   * A background task's answer from its stored session (the task ID is its session ID), or `null`
   * while it runs or can't be read: the last stored message, when it's the Bot's text.
   */
  async storedAnswer(this: ChatThread, taskId: string): Promise<string | null> {
    const http = this.context.http ? this.context.http() : this.context.isDemo ? null : gatewayHTTP(this.context.gatewayId)
    if (!http) return null
    const query = `profile=${encodeURIComponent(this.context.profile())}&order=latest&limit=5&inline_images=false`
    try {
      const page = await http<unknown>(`/api/sessions/${encodeURIComponent(taskId)}/messages?${query}`)
      const messages = rows(field(page, 'messages'))
      const time = (row: unknown) => Number(field(row, 'timestamp')) || 0
      const last = messages.reduce<unknown>((newest, row) => (newest === undefined || time(row) > time(newest) ? row : newest), undefined)
      const calls = field(last, 'tool_calls')
      if (str(field(last, 'role')) !== 'assistant' || !(calls === undefined || calls === null || (Array.isArray(calls) && calls.length === 0))) return null
      return nonBlank(str(field(last, 'content'))?.trim()) ?? null
    } catch {
      return null
    }
  }
}
