/**
 * Port of UsualUI/QuickMessage/QuickMessageView+Sending.swift, QuickSend.swift and
 * QuickMessageView.swift's `QuickAnswer`, in the main window for the ⌥Space panel: a message goes
 * now, waits for its chat to open, or stays in the box with why; then what comes back is told until
 * the panel starts a new message.
 */
import type { FromMain, PanelAnswer, PanelSending } from '@/features/trials/desk'
import { attachmentsFrom } from '@/features/composer/attachments'
import { withPastes } from '@/features/composer/longPaste'
import { chatPreferences } from '@/features/settings/chatPreferences'
import { contactPath } from '@/features/shell/routes'
import { lostTurnTitle } from '@/features/thread/cards/LostTurnCard'
import { isToolActivity, workingWords } from '@/features/thread/transcriptRows'
import type { Attachment } from '@/model/chat/attachment'
import type { ChatThread } from '@/model/chat/ChatThread'
import { isPasted } from '@/model/chat/pastedText'
import type { ApprovalChoice } from '@/model/chat/prompts'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import { failureTitle } from '@/model/chat/turnFailure'
import { type Contact, profileOf } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { filesProblem, sendWithFiles, takesFiles } from '@/model/rooms/roomFiles'
import type { RoomThread } from '@/model/rooms/RoomThread'
import { roomIdOf } from '@/model/rooms/room'
import { sidebarWaitingRows } from '@/model/sidebar/waiting'
import { stopwatch, watch } from '@/model/watch/watch'

/** Whether a message can go now, waits for its chat, or can't go, and why. */
export type Readiness = { kind: 'ready' | 'opening' | 'holds' } | { kind: 'blocked'; words: string }

export function readiness(state: { canSend: boolean; isOffline: boolean; failure: string | null; roomServiceStopped?: boolean; canHold?: boolean }): Readiness {
  if (state.canSend) return { kind: 'ready' }
  if (state.isOffline) return state.canHold ? { kind: 'holds' } : { kind: 'blocked', words: 'Not sent: you’re offline. Send again once Usual Bot reconnects.' }
  if (state.failure) return { kind: 'blocked', words: state.failure }
  if (state.roomServiceStopped) return { kind: 'blocked', words: 'The gateway’s room service isn’t running, so Bots won’t answer.' }
  return { kind: 'opening' }
}

/** Where a message goes: a Bot's chat, or a room. */
class Place {
  readonly room: RoomThread | null
  readonly thread: ChatThread | null

  constructor(
    readonly gateway: GatewayModel,
    readonly contact: Contact
  ) {
    const isRoom = roomIdOf(contact.id) !== null
    if (!isRoom) gateway.openThread(contact)
    this.room = isRoom ? gateway.room(contact.id) : null
    this.thread = isRoom ? null : gateway.thread(contact)
  }

  get items(): readonly TranscriptItem[] {
    return this.room?.state.items ?? this.thread?.state.items ?? []
  }

  get readiness(): Readiness {
    const { gateway, room, thread } = this
    const isOffline = !gateway.isDemo && gateway.linkState.kind === 'offline'
    if (thread) return readiness({ canSend: thread.canSend, isOffline, failure: thread.phase === 'failed' ? thread.failure : null, canHold: thread.canHold })
    return readiness({ canSend: room?.canSend ?? false, isOffline, failure: room?.phase === 'failed' ? room.failure : null, roomServiceStopped: room ? !room.driverRunning : false })
  }

  /** Why files can't go now; `null` when they can. They don't queue behind a running reply here. */
  filesProblem(files: Attachment[]): string | null {
    const { room, thread, contact } = this
    if (room) return takesFiles(room) || room.isSample ? filesProblem(files) : 'This gateway’s rooms take text only. Remove the picture or pasted text.'
    if (!thread || thread.canSendAttachments) return null
    return thread.state.isRunning ? `Files can’t go during ${contact.name}’s reply. Send again after it.` : `${contact.name} can’t take files right now. Send again in a moment.`
  }

  /** Calls `changed` after each change of the chat's or the link's. Returns the way to stop. */
  follow(changed: () => void): () => void {
    const { gateway, room, thread } = this
    const stops = [gateway.subscribe(changed)]
    // `streaming` has the words as they come; the chat itself says when it starts and ends.
    if (thread) stops.push(thread.subscribe(changed), thread.streaming.subscribe(changed))
    if (room) stops.push(room.subscribe(changed))
    return () => stops.forEach((stop) => stop())
  }

  /** Once the chat opened, or can't; by its changes, not the clock, as a hidden window's timers come once a second. `false` when taken back. */
  whenSettled(taken: AbortSignal): Promise<boolean> {
    if (this.readiness.kind !== 'opening') return Promise.resolve(true)
    return new Promise((resolve) => {
      const done = (went: boolean) => {
        stop()
        resolve(went)
      }
      const stop = this.follow(() => this.readiness.kind !== 'opening' && done(true))
      taken.addEventListener('abort', () => done(false))
    })
  }
}

/** Sends one message, telling `tell` how it goes. Resolves to where the conversation stood before it, or `null` when it didn't go or nothing answers it yet. */
export async function deliver(gateway: GatewayModel, contact: Contact, text: string, given: File[], tell: (sending: PanelSending) => void, taken = new AbortController().signal): Promise<{ place: Place; start: number } | null> {
  const ms = stopwatch()
  const stays = (words: string) => {
    watch('panel.not_sent', { ms: ms() })
    tell({ state: 'stays', words })
    return null
  }
  const place = new Place(gateway, contact)
  let files = await attachmentsFrom(given)
  let message = text
  if (place.readiness.kind === 'opening') {
    tell({ state: 'opening' })
    if (!(await place.whenSettled(taken))) return null
  }
  // Long pastes alone that can't go up as files now go as their text, which can wait or steer.
  if (files.length > 0 && files.every((file) => isPasted(file.name)) && (place.readiness.kind !== 'ready' || place.filesProblem(files) !== null)) {
    message = await withPastes(message, files)
    files = []
  }
  const now = place.readiness
  if (now.kind === 'blocked') return stays(now.words)
  const start = place.items.length
  const { room, thread } = place
  if (files.length > 0) {
    if (now.kind !== 'ready') return stays('Not sent: you’re offline. Send again once Usual Bot reconnects.')
    const problem = place.filesProblem(files)
    if (problem) return stays(problem)
    tell({ state: 'uploading' })
    const went = room ? await sendWithFiles(room, message, files) : ((await thread?.sendWithAttachments(message, files)) ?? false)
    if (!went) return stays('Not sent. Try again.')
  } else if (now.kind === 'holds') {
    // A command can't wait.
    if (message.trimStart().startsWith('/')) return stays('Commands need a connection. Send it again once Usual Bot reconnects.')
    thread?.send(message)
    watch('panel.sent', { ms: ms(), to: 'bot', held: true })
    tell({ state: 'sent', words: `You’re offline. Queued in ${contact.name}’s chat.` })
    return null
  } else if (room) room.send(message)
  else thread?.send(message)
  watch('panel.sent', { ms: ms(), to: room ? 'room' : 'bot', files: files.length || null })
  tell({ state: 'sent' })
  return { place, start }
}

/** What came since the panel's first message: replies, the Bot at work, and what it asks. */
export function answerOf(place: Place, start: number): PanelAnswer {
  const { gateway, contact, room, thread } = place
  const showsTools = chatPreferences.advancedView
  const items = place.items.slice(Math.min(start, place.items.length)).filter((item) => showsTools || !isToolActivity(item))
  const common = { bot: contact.id, path: contactPath(gateway.id, contact.id), items, draft: '', authors: {}, questions: [], failure: null }
  if (room) {
    const names = [...room.working].map((id) => room.state.name(id)).sort()
    return {
      ...common,
      profile: null,
      authors: Object.fromEntries(items.flatMap(({ content }) => (content.kind === 'member' ? [[content.id, room.state.name(content.id)]] : []))),
      working: !room.isBusy ? null : names.length === 0 ? 'Bots are replying…' : `${new Intl.ListFormat(undefined, { type: 'conjunction' }).format(names)} replying…`,
      approvals: room.approvals.map((approval) => ({ prompt: approval.prompt, asker: room.state.name(approval.memberId) })),
      others: room.retries.length > 0 ? [`A reply in ${contact.name} didn’t finish`] : [],
      isAnswering: room.activity !== 'idle'
    }
  }
  if (!thread) return { ...common, profile: null, working: null, approvals: [], others: [], isAnswering: false }
  const { state } = thread
  const others = sidebarWaitingRows(gateway, false).filter((row) => row.contact.id === contact.id && row.action.kind === 'open' && !thread.questions.some((question) => question.id === row.id))
  const { failure } = state
  return {
    ...common,
    profile: profileOf(contact),
    // The last item is a copy: the chat changes its own in place.
    draft: state.draft,
    working: state.isRunning && !thread.needsYou ? workingWords(state).text : null,
    approvals: thread.approvals.map((prompt) => ({ prompt, asker: contact.name })),
    questions: [...thread.questions],
    others: [...(thread.lostTurns.length > 0 ? [lostTurnTitle] : []), ...others.map((row) => row.title)],
    failure: failure ? { title: failureTitle(failure) ?? `${contact.name} couldn’t reply.`, detail: failure.detail } : null,
    // Its reply, not its background work, which can go on long after.
    isAnswering: thread.needsYou || state.isRunning || thread.goalPhase === 'working'
  }
}

/** The panel's one conversation. */
export class QuickChat {
  private shown: { place: Place; start: number; stop: () => void } | null = null
  private waiting: { id: string; taken: AbortController } | null = null
  private before = ''
  private isTelling = false

  constructor(
    private readonly gateway: () => GatewayModel | null,
    private readonly say: (message: FromMain) => void
  ) {}

  async send({ id, bot, text, files }: { id: string; bot: string; text: string; files: Array<{ name: string; data: Blob }> }) {
    const tell = (sending: PanelSending) => this.say({ to: 'others', is: 'sending', id, sending })
    const gateway = this.gateway()
    const contact = gateway?.orderedContacts.find((candidate) => candidate.id === bot)
    if (!gateway || !contact) return tell({ state: 'stays', words: 'That Bot isn’t here any more. Pick another.' })
    const taken = new AbortController()
    this.waiting = { id, taken }
    try {
      const went = await deliver(gateway, contact, text, files.map(({ name, data }) => new File([data], name, { type: data.type })), tell, taken.signal)
      if (went && this.shown?.place.contact.id !== contact.id) this.follow(went.place, went.start)
    } catch {
      tell({ state: 'stays', words: 'Not sent. Try again.' })
    } finally {
      if (this.waiting?.id === id) this.waiting = null
    }
  }

  takeBack(id: string) {
    if (this.waiting?.id === id) this.waiting.taken.abort()
  }

  answerApproval(id: string, choice: ApprovalChoice) {
    const { room, thread } = this.shown?.place ?? {}
    const approval = thread?.approvals.find((candidate) => candidate.id === id)
    if (approval) thread?.answerApproval(approval, choice)
    const asked = room?.approvals.find((candidate) => candidate.prompt.id === id)
    if (asked) room?.answer(asked, choice)
  }

  answerQuestion(id: string, answers: Record<string, string[]> | null) {
    const thread = this.shown?.place.thread
    const question = thread?.questions.find((candidate) => candidate.id === id)
    if (!thread || !question) return
    if (answers) thread.answerQuestion(question, answers)
    else thread.skipQuestion(question)
  }

  /** The message and its answer go on in the chat. */
  newMessage() {
    this.shown?.stop()
    this.shown = null
    this.before = ''
  }

  private follow(place: Place, start: number) {
    this.newMessage()
    const since = stopwatch()
    let words = false
    const look = () => {
      this.isTelling = false
      if (this.shown?.place !== place) return
      const answer = answerOf(place, start)
      if (!words && (answer.draft !== '' || answer.items.some(({ content }) => content.kind === 'assistant'))) {
        words = true
        watch('panel.first_words', { ms: since() })
      }
      const now = JSON.stringify(answer)
      if (now === this.before) return
      this.before = now
      this.say({ to: 'others', is: 'answer', answer: JSON.parse(now) as PanelAnswer })
    }
    const soon = () => {
      if (this.isTelling) return
      this.isTelling = true
      queueMicrotask(look)
    }
    this.shown = { place, start, stop: place.follow(soon) }
    look()
  }
}
