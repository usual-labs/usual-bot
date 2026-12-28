/**
 * Port of UsualUI/QuickMessage/PushToTalk.swift, for a page.
 *
 * Push to talk: while the key is held the microphone listens, as dictation does, and
 * letting go sends what it heard to one Bot or room. The reply comes as any other, in the chat, and
 * read aloud if Settings asks. The Mac hears the key in any app; a page hears it only while it has
 * the keyboard (`usePushToTalkKey`). The shell owns the key and the pill; this owns the listening
 * and the sending.
 */
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { Observable } from '@/model/observable'
import { roomIdOf } from '@/model/rooms/room'
import { Dictation } from '@/model/voice/dictation'
import { dictationEars } from '@/model/voice/macSpeech'
import { readAloudModel } from '@/model/voice/readAloud'
import { voiceServices } from '@/model/voice/services'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import type { ChatThread } from '@/model/chat/ChatThread'
import { profileOf } from '@/model/contact'
import { used } from '@/model/watch/used'

export type PushToTalkPhase =
  | { kind: 'idle' }
  | { kind: 'listening' }
  /** Let go: the last words are coming, or the chat is opening. */
  | { kind: 'sending' }
  /** Sent, or left in the chat to send once Usual Bot reconnects. */
  | { kind: 'sent'; note: string }
  /** Nothing went, and why. */
  | { kind: 'problem'; message: string }

export interface PushToTalkSettings {
  /** The Bot or room Settings picked; empty follows the chat on screen. */
  recipient: (gatewayId: string) => string
  /** Where it goes with nothing picked, before the chat on screen: Quick Message's last Bot, where there's one. */
  lastRecipient?: (gatewayId: string) => string | null
  /** Read the reply aloud when it's done (chats only). */
  readsReply: () => boolean
}

type Recipient = { kind: 'found'; contact: Contact } | { kind: 'missing' } | { kind: 'noBots' }

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export class PushToTalk extends Observable {
  phase: PushToTalkPhase = { kind: 'idle' }
  /** What was heard so far. */
  words = ''
  /** Who it goes to, as the pill names them. */
  recipientName = ''
  readonly dictation: Dictation

  private recipient: Contact | null = null
  /** Counts presses, so a late step of an old one leaves the next alone. */
  private press = 0
  private fade: ReturnType<typeof setTimeout> | null = null
  private replyWatch = 0

  constructor(
    private readonly gateway: () => GatewayModel | null,
    private readonly inCall: () => boolean,
    private readonly settings: PushToTalkSettings,
    dictation?: Dictation
  ) {
    super()
    this.dictation =
      dictation ??
      new Dictation(
        () => {
          const model = this.gateway()
          return model ? voiceServices(model).transcriber : null
        },
        undefined,
        dictationEars
      )
    this.dictation.subscribe(() => this.changed())
  }

  /** Bots and rooms to send to, in the sidebar's order, for Settings. */
  static recipients(model: GatewayModel): Contact[] {
    return model.orderedContacts
  }

  /** Settings picked a Bot or room that isn't here any more. */
  static pickIsMissing(model: GatewayModel, id: string): boolean {
    return id !== '' && !PushToTalk.recipients(model).some((contact) => contact.id === model.currentId(id))
  }

  /** The microphone's recent loudness, for the pill's waveform. */
  get levels(): readonly number[] {
    return this.dictation.levels
  }

  /** Why it can't hear you, while the key is still held. Letting go then sends nothing. */
  get listeningProblem(): string | null {
    const state = this.dictation.state
    return state.kind === 'failed' || state.kind === 'denied' ? state.message : null
  }

  /** The key went down: start listening for the chosen recipient. */
  begin() {
    if (this.phase.kind === 'listening' || this.phase.kind === 'sending') return
    this.press++
    this.clearFade()
    this.words = ''
    // A call, or the message box's dictation, has the microphone; it would hear you twice.
    if (this.inCall()) return this.show({ kind: 'problem', message: 'You’re in a call. Try again after it.' })
    if ([...Dictation.active].some((other) => other !== this.dictation)) return this.show({ kind: 'problem', message: 'Finish dictating in the message box first.' })
    const model = this.gateway()
    const chosen = model ? this.chosenRecipient(model) : ({ kind: 'noBots' } as const)
    if (chosen.kind === 'missing') return this.show({ kind: 'problem', message: 'The Bot for Push to Talk is gone. Choose another in Settings › General.' })
    if (chosen.kind === 'noBots' || !model) return this.show({ kind: 'problem', message: 'No Bot to talk to yet. Add one first.' })
    const ears = this.dictation.ears
    if (ears?.isUndecided) {
      // The Mac's questions come up while the key is held; this hold sends nothing.
      void ears.allow()
      return this.show({ kind: 'problem', message: 'Allow the microphone, then hold the key again.' })
    }
    const contact = chosen.contact
    this.recipient = contact
    this.recipientName = contact.name
    const profile = contact.kind === 'room' ? null : profileOf(contact)
    this.dictation.start(
      '',
      profile,
      () => this.words,
      (words) => {
        this.words = words
        this.changed()
      }
    )
    this.phase = { kind: 'listening' }
    used('push_to_talk')
    this.changed()
    // Once the microphone is really on: the microphone would hear a reply being read.
    const press = this.press
    void this.whenListening(press).then((on) => {
      if (on) readAloudModel.stop()
    })
  }

  private async whenListening(press: number): Promise<boolean> {
    for (let tries = 0; tries < 100; tries++) {
      if (this.press !== press || this.phase.kind !== 'listening') return false
      if (this.dictation.state.kind === 'listening') return true
      await sleep(50)
    }
    return false
  }

  /** The key came up: send what was heard once its last words are in. */
  release() {
    if (this.phase.kind !== 'listening') return
    this.phase = { kind: 'sending' }
    this.changed()
    const press = this.press
    this.dictation.stop(true)
    void this.wordsIn(press).then(() => {
      if (this.press === press && this.phase.kind === 'sending') this.finish()
    })
  }

  /** Waits for dictation to finish transcribing (or fail). */
  private async wordsIn(press: number) {
    while (this.press === press && this.dictation.isActive) await sleep(50)
  }

  /** Escape, another key, a click, or a press too short to mean it: nothing is sent. */
  cancel() {
    if (this.phase.kind !== 'listening' && this.phase.kind !== 'sending') return
    this.press++
    this.dictation.cancel()
    this.words = ''
    this.phase = { kind: 'idle' }
    this.changed()
  }

  private chosenRecipient(model: GatewayModel): Recipient {
    const contacts = PushToTalk.recipients(model)
    const picked = this.settings.recipient(model.id)
    if (picked !== '') {
      const contact = contacts.find((candidate) => candidate.id === model.currentId(picked))
      return contact ? { kind: 'found', contact } : { kind: 'missing' }
    }
    const last = this.settings.lastRecipient?.(model.id)
    const quick = last ? contacts.find((candidate) => candidate.id === model.currentId(last)) : undefined
    if (quick) return { kind: 'found', contact: quick }
    // A page's nearest thing to Quick Message's last Bot: the chat you're looking at.
    const visible = model.visibleContactId ? contacts.find((candidate) => candidate.id === model.visibleContactId) : undefined
    const fallback = visible ?? contacts.find((candidate) => candidate.kind === 'agent') ?? contacts[0]
    return fallback ? { kind: 'found', contact: fallback } : { kind: 'noBots' }
  }

  private finish() {
    const state = this.dictation.state
    if (state.kind === 'failed' || state.kind === 'denied') {
      this.dictation.dismissProblem()
      return this.show({ kind: 'problem', message: state.message })
    }
    const message = this.words.trim()
    const contact = this.recipient
    const model = this.gateway()
    if (message === '' || !contact || !model) return this.show({ kind: 'problem', message: 'Nothing heard, so nothing sent.' })
    const roomId = roomIdOf(contact.id)
    if (roomId === null) model.openThread(contact)
    const press = this.press
    void (async () => {
      // A chat still opening, or the page still connecting: wait a little for it.
      for (let tries = 0; tries < 40; tries++) {
        if (this.press !== press) return
        if (this.ready(model, contact) !== 'opening') break
        await sleep(250)
      }
      if (this.press === press) this.send(model, contact, message)
    })()
  }

  private ready(model: GatewayModel, contact: Contact): 'ready' | 'holds' | 'opening' {
    const roomId = roomIdOf(contact.id)
    if (roomId !== null) return model.room(contact.id)?.canSend ? 'ready' : 'opening'
    const thread = model.thread(contact)
    if (thread.canSend) return 'ready'
    // Offline, speech waits in the chat as a typed message does (`threadOutbox.ts`).
    return thread.canHold ? 'holds' : 'opening'
  }

  private send(model: GatewayModel, contact: Contact, message: string) {
    const roomId = roomIdOf(contact.id)
    switch (this.ready(model, contact)) {
      case 'ready':
        if (roomId !== null) {
          model.room(contact.id)?.send(message)
        } else {
          const thread = model.thread(contact)
          const start = thread.state.items.length
          thread.send(message)
          if (this.settings.readsReply()) void this.readReply(thread, start)
        }
        return this.show({ kind: 'sent', note: `Sent to ${contact.name}` })
      case 'holds':
        model.thread(contact).send(message)
        return this.show({ kind: 'sent', note: `You’re offline. Queued in ${contact.name}’s chat.` })
      case 'opening':
        return this.show({ kind: 'problem', message: `Not sent: ${contact.name}’s chat didn’t open in time.` })
    }
  }

  /** Shows a result for a few seconds, then the pill goes. */
  private show(result: PushToTalkPhase) {
    this.phase = result
    this.changed()
    this.clearFade()
    this.fade = setTimeout(
      () => {
        if (this.phase !== result) return
        this.phase = { kind: 'idle' }
        this.changed()
      },
      result.kind === 'problem' ? 5_000 : 2_000
    )
  }

  private clearFade() {
    if (this.fade) clearTimeout(this.fade)
    this.fade = null
  }

  /** Reads the reply aloud once it's finished, unless you've talked again since. */
  private async readReply(thread: ChatThread, start: number) {
    const watch = ++this.replyWatch
    const press = this.press
    // Up to ten minutes; a longer reply is there to read in the chat.
    for (let tries = 0; tries < 1_200; tries++) {
      await sleep(500)
      if (this.replyWatch !== watch || this.press !== press) return
      const reply = thread.state.isRunning ? null : lastReply(thread.state.items, start)
      if (!reply) continue
      readAloudModel.read(reply.text, `pushToTalk:${thread.contactId}:${reply.item}`)
      return
    }
  }
}

/** The last thing the Bot said after `start`, with its item's id. */
export function lastReply(items: readonly TranscriptItem[], start: number): { item: number; text: string } | null {
  for (let index = items.length - 1; index >= start; index--) {
    const content = items[index].content
    if (content.kind === 'assistant' && content.text !== '') return { item: items[index].id, text: content.text }
  }
  return null
}
