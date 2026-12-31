/** Undo, Edit and Try Again on your messages. A mixin of `ChatThread`. */
import { describeError } from '@/gateway/errors'
import { field, int } from '@/gateway/json'
import type { Link } from '@/gateway/link'
import { refLine, splitAttachments } from '@/model/chat/attachment'
import type { ChatThread } from '@/model/chat/ChatThread'
import { goalStep } from '@/model/chat/gatewayTurn'
import { commandIn, leftOutNotice } from '@/model/chat/slashCommand'
import { ThreadState } from '@/model/chat/threadState'
import { type ContentKind, isPrompt, parseHistory, type TranscriptItem } from '@/model/chat/transcriptItem'

/** What replacing an item takes out of the chat with it. */
export interface RewindCost {
  /** Messages after it: replies, yours, and what Hermes delivered. */
  messages: number
  /** Those Hermes started itself: routine and background results, other Bots' messages. */
  fromHermes: number
  /** Steps the Bot took in them (commands, files, searches), which stay done. */
  steps: number
  /** More than the last exchange goes. */
  reachesBack: boolean
}

/** Worth asking first: more than the last exchange goes, or the Bot acted and that stays. */
export function needsConfirmation(cost: RewindCost): boolean {
  return cost.reachesBack || cost.steps > 0
}

const fromHermesKinds: ContentKind[] = ['result', 'routine', 'botMessage', 'botAnswer']
/** What a reply can answer that isn't a message of yours, so there's none to ask again. */
export const otherPromptKinds: ContentKind[] = [...fromHermesKinds, 'pagePrompt']
/** Something said, rather than a step, a notice or a list. */
const messageKinds: ContentKind[] = ['user', 'assistant', 'member', 'background', 'output', 'result', 'routine', 'botMessage', 'botAnswer', 'pagePrompt']

/** What Edit puts back in the message box: the text and any file references. Images went with the old message and would have to be attached again. */
export function editableText(item: TranscriptItem): string {
  if (item.content.kind !== 'user') return ''
  const split = splitAttachments(item.content.text)
  const files = split.attachments.filter((ref) => ref.kind === 'file').map(refLine)
  return [split.text, ...files].filter((part) => part !== '').join('\n\n')
}

/**
 * Finds `item` in the gateway's copy by its words, counting from the newest among messages that say
 * the same. This page's copy can hold lines the gateway's doesn't, such as your answer to a question,
 * so position alone won't do. `null` rather than a guess.
 */
export function rowIn(item: TranscriptItem, items: readonly TranscriptItem[], stored: readonly TranscriptItem[]): number | null {
  const words = (candidate: TranscriptItem) => (candidate.content.kind === 'user' ? splitAttachments(candidate.content.text).text.trim() : null)
  const wanted = words(item)
  const index = items.findIndex((candidate) => candidate.id === item.id)
  if (wanted === null || index < 0) return null
  const newer = items.slice(index + 1).filter((candidate) => words(candidate) === wanted).length
  const same = stored.filter((candidate) => words(candidate) === wanted)
  // Unless both copies hold as many, the count could land on another message that says the same.
  if (same.length !== items.filter((candidate) => words(candidate) === wanted).length || same.length <= newer) return null
  return same[same.length - 1 - newer].rowId
}

export function rewindRefusal(error: unknown): string {
  const reason = describeError(error)
  if (reason.includes('compacted:')) return 'it was summarised, so the chat can’t go back to it.'
  if (reason.includes('no longer in session history')) return 'it’s no longer in the chat on the gateway.'
  return reason
}

async function storedHistory(link: Link, sessionId: string) {
  try {
    const result = await link.request('session.history', { session_id: sessionId })
    const messages = field(result, 'messages')
    return Array.isArray(messages) ? parseHistory(messages) : null
  } catch {
    return null
  }
}

export class ThreadEdit {
  /** Your newest message, the one Undo and Edit act on. */
  get lastSent(): TranscriptItem | null {
    const items = (this as unknown as ChatThread).state.items
    for (let index = items.length - 1; index >= 0; index--) if (items[index].content.kind === 'user') return items[index]
    return null
  }

  /** Why messages can't be edited, answered again or taken back right now, in words; `null` when they can. The chat changes between replies, one change at a time. */
  get rewindUnavailable(): string | null {
    const thread = this as unknown as ChatThread
    if (!thread.canSend) return 'Not connected to the gateway. Try again once it’s back.'
    // An approval or question belongs to a reply even when this page hasn't seen it start.
    if (thread.state.isRunning || thread.approvals.length > 0 || thread.questions.length > 0) {
      return thread.activity === 'needsYou' ? 'The reply is waiting on you. Answer it or stop it first.' : 'Wait for the reply to end, or stop it.'
    }
    if (thread.isUploading || thread.isRewinding) return 'Wait for the last change to finish.'
    // Between two of a goal's replies, the next is about to start.
    if (thread.goalPhase === 'working') return 'The goal’s next reply is about to start. Stop the goal first.'
    return null
  }

  get canRewind(): boolean {
    const thread = this as unknown as ChatThread
    return thread.rewindUnavailable === null && thread.lastSent !== null
  }

  /**
   * The Bot's newest reply, when it answers your last message: the one Try Again is offered on. A
   * reply to something Hermes delivered itself (a routine's result, another Bot's message), or to what
   * an artifact's page sent, has no message of yours to ask again.
   */
  get retryReply(): TranscriptItem | null {
    const thread = this as unknown as ChatThread
    const last = thread.lastSent
    const items = thread.state.items
    const index = last === null ? -1 : items.findIndex((item) => item.id === last.id)
    if (index < 0) return null
    const after = items.slice(index + 1)
    if (after.some((item) => otherPromptKinds.includes(item.content.kind))) return null
    // Nor has a reply to one of a goal's own turns.
    if (after.some((item) => item.content.kind === 'notice' && item.content.text === goalStep)) return null
    return after.filter((item) => item.content.kind === 'assistant').pop() ?? null
  }

  /** Why Try Again can't run, in words. A picture that went with the message can't be sent a second time from here. */
  get tryAgainUnavailable(): string | null {
    const thread = this as unknown as ChatThread
    const reason = thread.rewindUnavailable
    if (reason !== null) return reason
    const last = thread.lastSent
    if (last?.content.kind !== 'user') return null
    if (splitAttachments(last.content.text).attachments.some((ref) => ref.kind === 'image')) {
      return 'A picture can’t be sent again. Send it as a new message.'
    }
    return null
  }

  /** `null` for anything but a message of yours in this chat. */
  rewindCost(this: ChatThread, item: TranscriptItem): RewindCost | null {
    const index = this.state.items.findIndex((candidate) => candidate.id === item.id)
    if (item.content.kind !== 'user' || index < 0) return null
    const cost: RewindCost = { messages: 0, fromHermes: 0, steps: 0, reachesBack: false }
    for (const later of this.state.items.slice(index + 1)) {
      const content = later.content
      if (isPrompt(later)) {
        cost.messages += 1
        cost.reachesBack = true
      } else if (fromHermesKinds.includes(content.kind)) {
        cost.messages += 1
        cost.fromHermes += 1
        cost.reachesBack = true
      } else if (content.kind === 'activity') {
        cost.steps += content.steps.length
      } else if (content.kind === 'botAsk') {
        // A message to another Bot was delivered, and stays.
        cost.steps += 1
      } else if (content.kind !== 'notice' && content.kind !== 'progress') {
        cost.messages += 1
      }
    }
    return cost
  }

  /** Takes back your last message and everything after it, on the gateway (so every attached app sees it) and here. Resolves to whether anything was removed. */
  async undo(this: ChatThread): Promise<boolean> {
    const last = this.lastSent
    if (this.isDemo && this.canRewind && last) {
      this.state.rewind(last.id)
      this.update()
      return true
    }
    const sessionId = this.sessionId
    const link = this.context.link()
    if (!this.canRewind || sessionId === null || !link || !last) return false
    this.isRewinding = true
    this.update()
    try {
      try {
        const result = await link.request('session.undo', { session_id: sessionId })
        if ((int(field(result, 'removed')) ?? 0) <= 0) {
          this.state.addNotice('There’s nothing to undo.')
          return false
        }
      } catch (error) {
        this.state.addNotice(`Couldn’t undo: ${describeError(error)}`)
        return false
      }
      // The gateway's copy decides what's left; this page's guess stands in if it can't answer.
      const history = await storedHistory(link, sessionId)
      if (history) this.replaceTranscript(history)
      else this.state.rewind(last.id)
      return true
    } finally {
      this.isRewinding = false
      this.update()
    }
  }

  /**
   * Replaces a message of yours with `text` and asks again; everything after it goes. If nothing
   * could be removed, `text` goes back to the message box (`prefill`) rather than being lost.
   */
  async editMessage(this: ChatThread, item: TranscriptItem, raw: string): Promise<void> {
    const text = raw.trim()
    if (text === '') return
    const giveBack = () => {
      this.prefill = text
      this.update()
    }
    if (!this.canRewind || item.content.kind !== 'user' || !this.state.items.some((candidate) => candidate.id === item.id)) return giveBack()
    // Your last message goes the way Undo does, which every gateway has.
    if (item.id === this.lastSent?.id) {
      if (!(await this.undo())) return giveBack()
      return this.send(text)
    }
    if (this.isDemo) {
      this.state.rewind(item.id)
      this.update()
      return this.send(text)
    }
    const sessionId = this.sessionId
    const link = this.context.link()
    if (sessionId === null || !link) return
    // `send` would run these instead of sending them, after the chat was already cut.
    const firstWord = text.split(' ')[0].toLowerCase()
    if (commandIn(text, this.commands) !== null || leftOutNotice(text) !== null || ['/btw', '/bg', '/background', '/reasoning'].includes(firstWord)) {
      this.state.addNotice('A command can’t replace a message. Nothing was removed.')
      return giveBack()
    }
    this.isRewinding = true
    this.update()
    try {
      const row = await this.rowOf(item, sessionId, link)
      if (row === null) {
        this.state.addNotice('Couldn’t find that message on the gateway. Nothing was removed.')
        return giveBack()
      }
      const before = this.state.copy()
      const params: Record<string, unknown> = {
        session_id: sessionId,
        text,
        truncate_before_row_id: row,
        // You were told what goes before this was sent (`RewindCost`).
        confirm_truncate: true,
        confirm_deep_truncate: true
      }
      const index = before.items.findIndex((candidate) => candidate.id === item.id)
      if (!before.items.slice(0, index).some((candidate) => messageKinds.includes(candidate.content.kind))) params.confirm_empty_truncate = true
      this.state.rewind(item.id)
      this.state.sendLocally(text)
      this.noteSent()
      this.update()
      try {
        await link.request('prompt.submit', params)
      } catch (error) {
        // The Webapp cuts and sends in two calls, so the cut may have happened: its copy decides.
        const history = await storedHistory(link, sessionId)
        if (history) this.replaceTranscript(history)
        else this.state = before
        this.state.addNotice(`Couldn’t replace your message: ${rewindRefusal(error)}`)
        giveBack()
      }
    } finally {
      this.isRewinding = false
      this.update()
    }
  }

  /** Asks your last message again, for a fresh answer in place of the Bot's last one. */
  async tryAgain(this: ChatThread): Promise<void> {
    const last = this.lastSent
    if (this.tryAgainUnavailable !== null || this.retryReply === null || !last) return
    await this.editMessage(last, editableText(last))
  }

  /** The gateway's row for `item`. Messages sent since the chat opened have none here, so the gateway's copy is read for them. */
  async rowOf(this: ChatThread, item: TranscriptItem, sessionId: string, link: Link): Promise<number | null> {
    if (item.rowId !== null) return item.rowId
    const history = await storedHistory(link, sessionId)
    if (!history) return null
    return rowIn(item, this.state.items, ThreadState.fromHistory(history, false).items)
  }
}
