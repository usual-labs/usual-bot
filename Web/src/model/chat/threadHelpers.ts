/**
 * Port of HermesKit/Chat/ChatThread+Helpers.swift. A mixin of `ChatThread`.
 *
 * Helpers (Hermes's subagents) report through `subagent.*` events, which `LiveActivity` follows.
 * These are the calls about them, all addressed to this chat's live session: which run now, for a chat
 * that attaches while they do; Stop and Steer one; and what it printed lately. A gateway that doesn't
 * answer `subagent.list` gets none of them.
 */
import { bool, field, nonBlank, str } from '@/gateway/json'
import { describeError } from '@/gateway/errors'
import type { ChatThread } from '@/model/chat/ChatThread'
import { endedHelper, type Helper } from '@/model/chat/liveActivity'

/** What a helper printed lately (`subagent.tail`). */
export interface HelperOutput {
  text: string
  /** Hermes keeps a helper's last 16 KB, and the page the end of that. */
  isCut: boolean
}

/** Enough to read how it's going; a peek shows the first lines and opens onto the rest. */
export const helperOutputKept = 4000

/** The demo's helpers' output, by subagent ID (`demo/chatCards.ts`). */
export const demoHelperOutput = new Map<string, string>()

const isMissing = (error: unknown) => (error as { code?: unknown } | null)?.code === -32601

export class ThreadHelpers {
  /** Stop, Steer and a helper's output are offered. */
  get controlsHelpers(): boolean {
    const thread = this as unknown as ChatThread
    return thread.helperControls || thread.isDemo || thread.context.isDemo
  }

  /** Whether this helper can be stopped or told something from here. */
  canControl(this: ChatThread, helper: Helper): boolean {
    return this.controlsHelpers && helper.status === 'running' && helper.subagentId !== undefined && (this.isAttached || this.isDemo || this.context.isDemo)
  }

  /** Reads which helpers run in this chat. Their events tell only of what happens after the attach. */
  checkHelpers(this: ChatThread) {
    const sessionId = this.sessionId
    const link = this.context.link()
    if (sessionId === null || !link) return
    const asked = Date.now()
    link.request('subagent.list', { session_id: sessionId }).then(
      (result) => {
        if (this.sessionId !== sessionId) return
        this.helperControls = true
        this.state.live.adoptHelpers(field(result, 'subagents'), asked)
        this.update()
      },
      (error: unknown) => {
        // Anything else leaves what this chat knew: the next attach asks again.
        if (isMissing(error)) this.helperControls = false
      }
    )
  }

  /** After Stop: helpers in the background run on, and the reply's own were stopped with it. The list says which still run. */
  helpersAfterStop(this: ChatThread) {
    if (this.isDemo || this.context.isDemo) return
    if (!this.helperControls) {
      this.state.live.stopRunningHelpers()
      this.state.live.dropFinishedHelpers()
      return
    }
    this.checkHelpers()
  }

  /** Stops one helper. The others and the reply go on; Hermes tells the Bot it was stopped. */
  stopHelper(this: ChatThread, id: string) {
    const helper = this.state.live.helpers.find((item) => item.id === id)
    if (this.busyHelpers.has(id) || !helper || !this.canControl(helper) || helper.subagentId === undefined) return
    if (this.isDemo || this.context.isDemo) {
      this.state.live.changeHelper(id, (item) => endedHelper(item, 'stopped', Date.now()))
      return this.update()
    }
    const sessionId = this.sessionId
    const link = this.context.link()
    if (sessionId === null || !link) return
    const params = { session_id: sessionId, subagent_id: helper.subagentId }
    this.busyHelpers.add(id)
    this.update()
    void (async () => {
      try {
        const result = await link.request('subagent.interrupt', params)
        if (bool(field(result, 'found')) === false) {
          // Either it ended and its end didn't reach this page, or Hermes lists it but can't reach it
          // from this session: the list follows a chat's lineage, Stop needs the exact live session.
          const asked = Date.now()
          const list = await link.request('subagent.list', { session_id: sessionId })
          this.state.live.adoptHelpers(field(list, 'subagents'), asked)
          if (this.state.live.helpers.some((item) => item.id === id && item.status === 'running')) {
            this.state.addViewNotice('A helper is still working, and this chat can’t stop it.', `“${helper.goal}” is still working, but Hermes can’t stop it from this chat.`)
          }
        } else {
          // Hermes's own end for it, which follows, says how it ended.
          this.state.live.changeHelper(id, (item) => endedHelper(item, 'stopped', Date.now()))
        }
      } catch (error) {
        const reason = describeError(error)
        this.state.addViewNotice(`Couldn’t stop a helper: ${reason}`, `Couldn’t stop “${helper.goal}”: ${reason}`)
      } finally {
        this.busyHelpers.delete(id)
        this.update()
      }
    })()
  }

  /** Tells a running helper something, as Steer tells the Bot. It reads it once its current step is done. */
  steerHelper(this: ChatThread, id: string, words: string) {
    const text = words.trim()
    const helper = this.state.live.helpers.find((item) => item.id === id)
    if (text === '' || this.busyHelpers.has(id) || !helper || !this.canControl(helper) || helper.subagentId === undefined) return
    if (this.isDemo || this.context.isDemo) {
      this.state.live.changeHelper(id, (item) => ({ ...item, steer: text }))
      return this.update()
    }
    const sessionId = this.sessionId
    const link = this.context.link()
    if (sessionId === null || !link) return
    this.busyHelpers.add(id)
    this.update()
    link
      .request('subagent.steer', { session_id: sessionId, subagent_id: helper.subagentId, text })
      .then(
        (result) => {
          if (str(field(result, 'status')) === 'rejected') this.state.addNotice(`“${helper.goal}” couldn’t take your message. It may be finishing.`)
          else this.state.live.changeHelper(id, (item) => ({ ...item, steer: text }))
        },
        (error: unknown) => this.state.addNotice(`Couldn’t send that to “${helper.goal}”: ${describeError(error)}`)
      )
      .finally(() => {
        this.busyHelpers.delete(id)
        this.update()
      })
  }

  /** The end of what a running helper has written so far; `null` when there's nothing yet or the gateway can't say. */
  async helperOutput(this: ChatThread, id: string): Promise<HelperOutput | null> {
    const helper = this.state.live.helpers.find((item) => item.id === id)
    if (!this.controlsHelpers || !helper || helper.subagentId === undefined) return null
    if (this.context.isDemo) {
      const text = demoHelperOutput.get(helper.subagentId)
      return text === undefined ? null : { text, isCut: false }
    }
    const sessionId = this.sessionId
    const link = this.context.link()
    if (sessionId === null || !link) return null
    const result = await link.request('subagent.tail', { session_id: sessionId, subagent_id: helper.subagentId }).catch(() => undefined)
    const text = nonBlank(str(field(result, 'text')))
    if (bool(field(result, 'available')) !== true || text === undefined) return null
    const scalars = [...text]
    return { text: scalars.slice(-helperOutputKept).join(''), isCut: bool(field(result, 'truncated')) === true || scalars.length > helperOutputKept }
  }
}
