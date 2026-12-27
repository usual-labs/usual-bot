/**
 * Port of the message box's state in UsualUI/Thread/ThreadPane.swift (`attachments`, `editing`,
 * `rewindRequest`) and its `MessageActions` (reply, quote, edit, try again, undo), as one object per
 * chat that the conversation and the message box share. The conversation's message actions call it;
 * the box shows what it holds.
 *
 * Quotes live in the chat's draft (`DraftEntry.quotes`), as on the Mac, so they wait with its text.
 * Files don't: they go when you leave the chat, as the Mac's do.
 */
import { announce } from '@/components/announce'
import type { AttachmentIntake } from '@/features/composer/attachments'
import type { SelectedWords } from '@/features/composer/selectionReply'
import type { Attachment } from '@/model/chat/attachment'
import { attachmentNotice } from '@/model/chat/attachmentNotice'
import type { ChatThread } from '@/model/chat/ChatThread'
import { editableText, needsConfirmation } from '@/model/chat/threadEdit'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import type { DraftQuote, Drafts } from '@/model/drafts'
import { Observable, useModel } from '@/model/observable'
import { addingQuote } from '@/features/composer/quotes'
import type { RewindRequest } from '@/features/composer/rewind'

export class ComposerState extends Observable {
  /** The message of yours you're rewriting: Send replaces it, and removes what came after it. */
  editing: number | null = null
  /** The text while you rewrite a message. Your draft waits meanwhile, and is back in the box once the edit is sent or stopped. */
  editText = ''
  /** Files waiting to go with the next message. */
  attachments: Attachment[] = []
  /** Under the attachments: what was dropped or pasted that isn't attached, and why. */
  notice: string | null = null
  /** Words of a message you're replying to, with where they are: the field for what you say to them is open there. */
  replying: SelectedWords | null = null
  /** An edit or Try Again that removes enough to ask first. */
  rewind: RewindRequest | null = null
  /** Goes up when something wants the box focused: a quote added, Edit. */
  focusRequests = 0

  constructor(
    readonly gatewayId: string,
    readonly contactId: string
  ) {
    super()
  }

  setEditText(text: string) {
    if (text === this.editText) return
    this.editText = text
    this.changed()
  }

  addAttachments(files: Attachment[]) {
    if (files.length === 0) return
    this.attachments = [...this.attachments, ...files]
    this.changed()
  }

  /**
   * What a drop or a paste gave. A drop read after you left its chat isn't attached, as a closed
   * chat keeps no files: the chat you're in now says so.
   */
  take(intake: AttachmentIntake) {
    const open = shown.get(this.gatewayId)
    if (open !== undefined && open !== this.contactId && intake.attachments.length > 0) {
      const left = attachmentNotice(intake.attachments.map((file) => ({ name: file.name, reason: { kind: 'chatLeft' } })))
      composerState(this.gatewayId, open).setNotice([left, intake.notice].filter(Boolean).join(' '))
      return
    }
    this.attachments = [...this.attachments, ...intake.attachments]
    this.setNotice(intake.notice)
  }

  setNotice(notice: string | null) {
    this.notice = notice
    if (notice) announce(notice)
    this.changed()
  }

  /** Reply on selected words: a field opens at them for what you say to them; `null` closes it. */
  replyToWords(words: SelectedWords | null) {
    if (this.replying === words) return
    this.replying = words
    this.changed()
  }

  /** A file changed in the box: a long paste you edited. */
  replaceAttachment(attachment: Attachment) {
    if (!this.attachments.some((file) => file.id === attachment.id)) return
    this.attachments = this.attachments.map((file) => (file.id === attachment.id ? attachment : file))
    this.changed()
  }

  removeAttachment(id: string) {
    this.attachments = this.attachments.filter((attachment) => attachment.id !== id)
    this.changed()
  }

  /** Takes out the files that went with a message; ones added while they uploaded stay. */
  sent(files: readonly Attachment[]) {
    this.attachments = this.attachments.filter((attachment) => !files.some((file) => file.id === attachment.id))
    this.changed()
  }

  requestFocus() {
    this.focusRequests++
    this.changed()
  }

  /** Edit on a message of yours: its text and file references go into the box, and what follows it shows faded. Quotes would make no sense on it. */
  startEditing(drafts: Drafts, item: TranscriptItem) {
    if (item.content.kind !== 'user') return
    drafts.setQuotes(this.contactId, [])
    this.editing = item.id
    this.editText = editableText(item)
    this.focusRequests++
    this.changed()
  }

  /** The box goes back to what you had typed before. */
  stopEditing() {
    if (this.editing === null && this.editText === '') return
    this.editing = null
    this.editText = ''
    this.changed()
  }

  /** Reply, or words picked from a message: a quote above the box, after any waiting. */
  reply(drafts: Drafts, quote: DraftQuote) {
    this.stopEditing()
    drafts.setQuotes(this.contactId, addingQuote(drafts.quotes(this.contactId), quote))
    this.requestFocus()
  }

  /** Try Again on the last reply: asks first when it removes more than the last exchange, or what the Bot acted on. */
  tryAgain(thread: ChatThread) {
    this.stopEditing()
    const last = thread.lastSent
    const cost = last ? thread.rewindCost(last) : null
    if (!cost) return
    if (needsConfirmation(cost)) {
      this.rewind = { request: { kind: 'tryAgain' }, cost }
      this.changed()
      return
    }
    void thread.tryAgain()
  }

  undo(thread: ChatThread) {
    this.stopEditing()
    void thread.undo()
  }

  /** @internal The box asks before an edit that removes enough. */
  askRewind(request: RewindRequest) {
    this.rewind = request
    this.changed()
  }

  /** Yes to the waiting question. */
  confirmRewind(thread: ChatThread) {
    const asked = this.rewind
    this.rewind = null
    if (!asked) return this.changed()
    if (asked.request.kind === 'tryAgain') {
      this.changed()
      void thread.tryAgain()
      return
    }
    this.editing = null
    this.editText = ''
    this.changed()
    void thread.editMessage(asked.request.item, asked.request.text)
  }

  /** No: an edit keeps its text in the box. */
  cancelRewind() {
    if (!this.rewind) return
    this.rewind = null
    this.changed()
  }

  /** Leaving the chat: its files and any edit go, as the Mac's box lets them go when the chat changes. */
  reset() {
    if (this.editing === null && this.attachments.length === 0 && this.rewind === null && this.editText === '' && this.notice === null && this.replying === null) return
    this.editing = null
    this.editText = ''
    this.attachments = []
    this.notice = null
    this.replying = null
    this.rewind = null
    this.changed()
  }
}

const states = new Map<string, ComposerState>()
/** The chat whose box was last shown on each gateway, to let go of the one before. */
const shown = new Map<string, string>()

/** The message box's state for a chat or room. */
export function composerState(gatewayId: string, contactId: string): ComposerState {
  const key = `${gatewayId}\n${contactId}`
  let state = states.get(key)
  if (!state) states.set(key, (state = new ComposerState(gatewayId, contactId)))
  return state
}

/** Re-renders as the chat's message box state changes. */
export function useComposerState(gatewayId: string, contactId: string): ComposerState {
  return useModel(composerState(gatewayId, contactId))
}

/** @internal The box for `contactId` is on screen: the chat shown before it lets go of its files and edit. */
export function composerShown(gatewayId: string, contactId: string) {
  const before = shown.get(gatewayId)
  shown.set(gatewayId, contactId)
  if (before !== undefined && before !== contactId) states.get(`${gatewayId}\n${before}`)?.reset()
}
