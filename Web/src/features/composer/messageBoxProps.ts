/** What the message box is given: a chat's, a room's, an edit's (UsualUI/Thread/MessageBox.swift). */
import type { ReactNode } from 'react'
import type { ApprovalKeys } from '@/features/composer/approvalKeys'
import type { Prefill } from '@/features/composer/boxHooks'
import type { AttachmentIntake } from '@/features/composer/attachments'
import type { Mention } from '@/features/composer/slash'
import type { Attachment } from '@/model/chat/attachment'
import type { SlashCommand } from '@/model/chat/slashCommand'
import type { DraftQuote } from '@/model/drafts'

/** What a message box needs to send files with a message. Rooms have none: they take text only. */
export interface AttachmentSending {
  attachments: Attachment[]
  add: (files: Attachment[]) => void
  /** What a paste gave, read, with why the rest of it isn't attached. */
  take: (intake: AttachmentIntake) => void
  /** Why what was dropped or pasted last isn't attached; `clearNotice` puts it away. */
  notice: string | null
  clearNotice: () => void
  /** The most any one file may take: a room takes less than a chat. */
  fileLimit?: number
  remove: (attachment: Attachment) => void
  /** A file changed in the box: a long paste you edited. */
  update: (attachment: Attachment) => void
  /** Between turns, or into the queue behind a reply, and not already uploading. */
  canSend: boolean
  isUploading: boolean
  /** Chats: Record Voice Note in the + menu. */
  takesVoiceNotes?: boolean
  send: (text: string, files: Attachment[]) => Promise<boolean>
  sent: (files: Attachment[]) => void
}

export interface MessageBoxProps {
  /** The chat or room this box writes to. */
  conversation: string
  gatewayId: string
  /** What's typed and not sent: the conversation's draft, or the edit's text. */
  text: string
  onText: (text: string) => void
  placeholder: string
  isRunning: boolean
  canSend: boolean
  /** Why nothing can be sent right now, in words: greyed Send says it. */
  cantSend: string | null
  stopLabel: string
  /** The Bot's colour on Send and the call; `null` in a room. */
  accent: string | null
  mentions?: Mention[]
  attaching?: AttachmentSending | null
  /** Messages you're replying to and words you added from them, quoted in front of yours. */
  quotes: DraftQuote[]
  onQuotes: (quotes: DraftQuote[]) => void
  /** Chats only: you're rewriting a message of yours; Send replaces it. */
  editing?: { label: string; stop: () => void } | null
  /** A phone's chat: the call button in the empty box. */
  startCall?: (() => void) | null
  /** The call running in this chat (`CallTray`), in the box's card above its row. */
  tray?: ReactNode
  /** While a call runs it has the microphone, so the box offers no mic or call. */
  inCall?: boolean
  /** Whose speech-to-text hears dictation: the chat's Bot, or `null` in a room (the gateway's own). */
  transcriptionContactId: string | null
  /** Skills and commands to offer after `/`; reloaded each time the menu opens. */
  commands?: { list: SlashCommand[]; load: () => void } | null
  /** Text given back to the box (`/retry`, a queued message's Edit, a failed room message). */
  prefill?: Prefill | null
  /** Chats only: on a phone the box opens up while you type; on a wide page Stop has a place of its own. */
  isChat?: boolean
  /** Chats only, while a reply runs: queues the message for when the reply ends, where Send steers it. */
  queue?: ((text: string) => void) | null
  send: (text: string) => void
  stop: () => void
  /** Goes up when something wants the box focused: a quote added, Edit. */
  focusRequests: number
  phone: boolean
  /** The oldest approval waiting above, which Return, 1 and 2 answer while the box is empty (`approvalKeys.ts`). */
  approvalKeys?: ApprovalKeys | null
}
