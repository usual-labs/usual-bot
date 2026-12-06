/**
 * Port of HermesKit/Chat/ChatThread+Goal.swift. A mixin of `ChatThread`.
 *
 * The goal is Hermes's own: it's kept with the chat on the gateway, judged there after every reply,
 * and carried on there with this page closed. This reads it (`session.control.read`, then
 * `session.control.update`) and changes it only with `session.control`. What a goal does between
 * replies, and why Stop is two calls, is in `docs/agents/canonical-protocol.md`.
 */
import { describeError } from '@/gateway/errors'
import { field, nonBlank, str, uuid } from '@/gateway/json'
import type { Link } from '@/gateway/link'
import type { ChatThread } from '@/model/chat/ChatThread'
import { type GoalPhase, goalStopReason, goalStopSentence, parseGoal } from '@/model/chat/goal'
import { goalStep, isGoalAdmission } from '@/model/chat/gatewayTurn'

export class ThreadGoal {
  /** How the goal stands, or `null` with no goal. */
  get goalPhase(): GoalPhase | null {
    const thread = this as unknown as ChatThread
    const goal = thread.goal
    if (!goal) return null
    if (goal.status === 'done') return 'done'
    if (goal.status === 'paused') return 'stopped'
    if (thread.state.isRunning || thread.goalTurnComing) return 'working'
    return goal.isWaiting ? 'waiting' : 'notRunning'
  }

  /**
   * Hermes is about to start the goal's next reply: one is queued behind the reply that just ended
   * (the gateway's listener). The demo, which has no queue, checks the last reply instead.
   */
  get goalTurnComing(): boolean {
    const thread = this as unknown as ChatThread
    return thread.isDemo ? thread.isCheckingGoal : thread.goalContinuations.length > 0
  }

  /** The goal's buttons work: attached, and not in the middle of another change to it. */
  get canChangeGoal(): boolean {
    const thread = this as unknown as ChatThread
    return thread.canSend && !thread.isChangingGoal
  }

  // MARK: - Reading it

  /** Reads the goal when the chat attaches. A gateway without goals refuses the call, and then nothing shows. */
  async loadGoal(this: ChatThread) {
    const sessionId = this.sessionId
    const link = this.context.link()
    if (sessionId === null || !link) return
    const seen = this.goalUpdates
    const result = await link.request('session.control.read', { session_id: sessionId }).catch(() => null)
    // An update that came while this was read is newer than it.
    if (this.goalUpdates !== seen || this.sessionId !== sessionId) return
    this.adoptGoal(field(result, 'control'), false)
    this.update()
  }

  /** Takes a control snapshot's goal. `live`: it changed while this page watched, so a goal that ended by itself is worth an alert. */
  adoptGoal(this: ChatThread, control: unknown, live: boolean) {
    const before = this.goal
    this.goalUpdates += 1
    const goal = parseGoal(field(control, 'goal'))
    this.goal = goal
    if (goal?.status !== 'active' || goal.isWaiting) this.isCheckingGoal = false
    if (!live || !goal || before?.status !== 'active' || before.text !== goal.text) return
    if (goal.status === 'done') {
      this.context.alert({ id: uuid(), kind: 'goalEnded', subtitle: goal.text, preview: goal.lastCheck ? `Done: ${goal.lastCheck}` : 'Done' })
    } else if (goal.status === 'paused' && goalStopReason(goal)?.kind !== 'byYou') {
      this.context.alert({ id: uuid(), kind: 'goalEnded', subtitle: goal.text, preview: goalStopSentence(goal) })
    }
  }

  /**
   * The goal's own turns in the gateway's list of what's waiting and running (`pending`). The ones
   * waiting can be taken back when you stop the goal; one that just started gets its line where its
   * reply begins, as nothing else says why the Bot started talking.
   */
  adoptGoalTurns(this: ChatThread, info: unknown) {
    const pending = field(info, 'pending')
    if (!Array.isArray(pending)) return
    const turns = pending.filter((row) => isGoalAdmission(str(field(row, 'input_id'))))
    this.goalContinuations = turns
      .filter((row) => field(row, 'status') === 'queued')
      .map((row) => str(field(row, 'admission_id')))
      .filter((id): id is string => id !== undefined)
    const started = turns.find((row) => field(row, 'status') === 'started')
    if (this.elsewhereTurnStart !== null && started !== undefined && field(started, 'text') !== undefined) {
      const start = this.elsewhereTurnStart
      this.elsewhereTurnStart = null
      this.state.insertPrompt({ role: 'user', text: str(field(started, 'text')), displayKind: 'internal_notification', reactions: [] }, start)
    }
  }

  /**
   * A reply ended. Without the gateway's queue (the demo) the goal still counts as working until
   * it's judged; Hermes judges only a reply that finished and said something.
   */
  goalReplyEnded(this: ChatThread, payload: unknown) {
    if (!this.isDemo || this.goal?.status !== 'active' || this.goal.isWaiting) return
    const finished = (str(field(payload, 'status')) ?? 'complete') === 'complete'
    this.isCheckingGoal = finished && nonBlank(str(field(payload, 'text'))) !== undefined
  }

  // MARK: - Your actions

  /**
   * Stops the goal: Hermes keeps it but starts nothing more for it, then the reply that's running is
   * stopped. In that order, because Hermes judges an interrupted reply like any other and would send
   * the Bot straight on.
   */
  stopGoal(this: ChatThread) {
    if (!this.canChangeGoal || this.goal?.status !== 'active') return
    if (this.isDemo) {
      this.goal = { ...this.goal, status: 'paused', pausedReason: 'user-paused' }
      this.state.addNotice('You stopped the goal')
      this.update()
      if (this.state.isRunning) this.stop()
      return
    }
    const sessionId = this.sessionId
    const link = this.context.link()
    if (sessionId === null || !link) return
    this.isChangingGoal = true
    this.update()
    void (async () => {
      try {
        try {
          await this.control('goal.pause', sessionId, link)
        } catch (error) {
          this.state.addNotice(`Couldn’t stop the goal: ${describeError(error)}`)
          return
        }
        // Turns Hermes had already queued for it would still run.
        for (const admission of this.goalContinuations) {
          await link.request('prompt.cancel', { session_id: sessionId, admission_id: admission }).catch(() => undefined)
        }
        this.state.addNotice('You stopped the goal')
        if (this.state.isRunning) this.stop()
      } finally {
        this.isChangingGoal = false
        this.update()
      }
    })()
  }

  /** Carries on with a goal that stopped or isn't running, with a full set of turns again. Hermes hands back the message that starts the next reply, for this page to send. */
  continueGoal(this: ChatThread) {
    if (!this.canChangeGoal || this.state.isRunning || !this.goal || this.goal.status === 'done') return
    if (this.isDemo) {
      this.goal = { ...this.goal, status: 'active', pausedReason: undefined, turnsUsed: 0 }
      this.state.addNotice(goalStep)
      this.state.beginTurn()
      this.update()
      return this.playDemoReply()
    }
    const sessionId = this.sessionId
    const link = this.context.link()
    if (sessionId === null || !link) return
    this.isChangingGoal = true
    this.update()
    void (async () => {
      try {
        const dispatch = await this.control('goal.resume', sessionId, link)
        const message = nonBlank(str(field(dispatch, 'message')))
        if (message === undefined) return
        this.state.addNotice(goalStep)
        this.state.beginTurn()
        this.update()
        await this.submit(message, sessionId, link)
      } catch (error) {
        this.state.addNotice(`Couldn’t continue the goal: ${describeError(error)}`)
      } finally {
        this.isChangingGoal = false
        this.update()
      }
    })()
  }

  /** Removes a goal that's done, stopped or not running. A working one is stopped first. */
  clearGoal(this: ChatThread) {
    if (!this.canChangeGoal || !this.goal || this.goalPhase === 'working') return
    if (this.isDemo) {
      this.goal = null
      return this.update()
    }
    const sessionId = this.sessionId
    const link = this.context.link()
    if (sessionId === null || !link) return
    this.isChangingGoal = true
    this.update()
    void this.control('goal.clear', sessionId, link)
      .catch((error) => this.state.addNotice(`Couldn’t clear the goal: ${describeError(error)}`))
      .finally(() => {
        this.isChangingGoal = false
        this.update()
      })
  }

  /** One `session.control` action. Its answer has the goal as it now stands, and what the command said (`dispatch`). */
  async control(this: ChatThread, action: string, sessionId: string, link: Link): Promise<unknown> {
    const result = await link.request('session.control', { session_id: sessionId, action })
    this.adoptGoal(field(result, 'control'), false)
    return field(result, 'dispatch') ?? {}
  }
}
