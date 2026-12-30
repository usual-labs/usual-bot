/**
 * A gateway's side chats: which there are, the ones open here, and what you can do with one. A Bot has one main
 * chat, and only that one is in the list of chats; its side chats are in its side pane and its Space.
 *
 * Hermes has the list. This device keeps a copy, so the tabs have their names before the link is up. A side chat
 * is a `ChatThread` like any other, under an ID of its own, beside `GatewayModel.threads` and not among them:
 * those are one for each Bot.
 */
import { errorWords } from '@/gateway/errors'
import { bool, field, num, rows, str, uuid } from '@/gateway/json'
import type { Link } from '@/gateway/link'
import { local } from '@/lib/storage'
import type { CachedThread } from '@/model/chat/cachedThread'
import type { ChatThread } from '@/model/chat/ChatThread'
import { ThreadState } from '@/model/chat/threadState'
import { type Contact, profileOf } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { GatewayStore } from '@/model/gateway/store'
import { Observable } from '@/model/observable'
import { addedMessage, isSideChatId, parseSideTitle, sessionOfSideChat, type SideChat, sideChatId, sideChatName, sideTitle, sideTitlePrefix, summaryPrompt } from '@/model/sideChats/sideChat'

const sideChatsKey = (gatewayId: string) => `sideChats.${gatewayId}`
/** The most Hermes lists in one go. */
const listLimit = 200
/** A chat changes several times as it replies; its list is read once after them. */
const changedDelayMs = 1500

export class SideChats extends Observable {
  /** Newest first. */
  private chats: SideChat[] = []
  /** The ones open or at work here, by ID. */
  readonly threads = new Map<string, ChatThread>()
  /** On screen now, in a tab or a window. */
  private readonly onScreen = new Set<string>()
  /** The ones that wait on you, as the sidebar last heard. */
  private readonly waiting = new Set<string>()
  /** Whose summary is being written. */
  private readonly adding = new Set<string>()
  /** The Bots a side chat is being started for. */
  private readonly starting = new Set<string>()
  private readonly reading = new Map<string, Promise<void>>()
  private readonly due = new Map<string, ReturnType<typeof setTimeout>>()
  /** The connection `lookOnce` last looked on. */
  private lookedOn = -1
  private readonly contacts = new Map<string, { bot: Contact; chat: SideChat; contact: Contact }>()

  constructor(private readonly model: GatewayModel) {
    super()
    if (!model.isDemo) this.load()
  }

  // MARK: - Reading

  /** A Bot's, newest first. */
  of(bot: string): SideChat[] {
    return this.chats.filter((chat) => chat.bot === bot)
  }

  get(id: string): SideChat | null {
    return this.chats.find((chat) => chat.id === id) ?? null
  }

  /** The Bot of a side chat, or `id` itself: whose notifications, name and picture it goes by. */
  ownerOf(id: string): string {
    return isSideChatId(id) ? (this.get(id)?.bot ?? id) : id
  }

  /** The Bot, as the chat views take it: under the side chat's ID, with its session. The same object until either changes. */
  contact(id: string): Contact | null {
    if (!isSideChatId(id)) return null
    const chat = this.get(id)
    const bot = chat && this.model.contact(chat.bot)
    if (!chat || !bot) return null
    const held = this.contacts.get(id)
    if (held?.bot === bot && held.chat === chat) return held.contact
    const contact: Contact = { ...bot, id, chatId: sessionOfSideChat(id), details: { ...bot.details, profile: profileOf(bot) }, unreadCount: 0, isMarkedUnread: false, activity: 'idle' }
    this.contacts.set(id, { bot, chat, contact })
    return contact
  }

  isOnScreen(id: string) {
    return this.onScreen.has(id)
  }

  isAdding(id: string) {
    return this.adding.has(id)
  }

  isStarting(bot: string) {
    return this.starting.has(bot)
  }

  /** The chats of `bot` that wait on you. */
  needingYou(bot: string): Array<{ chat: SideChat; thread: ChatThread }> {
    if (this.threads.size === 0) return []
    return this.of(bot).flatMap((chat) => {
      const thread = this.threads.get(chat.id)
      return thread?.needsYou ? [{ chat, thread }] : []
    })
  }

  // MARK: - Their chats

  /** Made when first asked for, as `GatewayModel.thread` is; `null` for one that isn't there. */
  thread(id: string): ChatThread | null {
    const made = this.threads.get(id)
    if (made || !this.get(id)) return made ?? null
    return this.add(this.model.makeChat(id))
  }

  /** @internal The offline copy's. */
  restore(id: string, cached: CachedThread) {
    if (this.get(id) && !this.threads.has(id)) this.add(this.model.makeChat(id, cached))
  }

  private add(thread: ChatThread): ChatThread {
    this.threads.set(thread.contactId, thread)
    this.changed()
    return thread
  }

  /** It's in view, or no longer: what it says counts as read meanwhile. */
  show(id: string, shown: boolean) {
    if (shown === this.onScreen.has(id)) return
    if (shown) this.onScreen.add(id)
    else this.onScreen.delete(id)
    const contact = shown ? this.contact(id) : null
    if (contact) {
      this.thread(id)
      this.model.openThread(contact)
      this.model.events.emit('alertsCleared', id)
    }
    this.model.shownChatsChanged()
  }

  /** @internal Something its tab or its row shows changed. */
  threadChanged(id: string) {
    const chat = this.get(id)
    const thread = this.threads.get(id)
    if (chat && thread) {
      if (!chat.name) this.nameByFirstMessage(chat, thread)
      const { line } = thread.sidebar
      if (line && line.date !== null && line.date > (chat.lastActive ?? 0)) this.edit(id, { line: line.text, lastActive: line.date })
    }
    this.changed()
    const needsYou = thread?.needsYou === true
    if (needsYou === this.waiting.has(id)) return
    if (needsYou) this.waiting.add(id)
    else this.waiting.delete(id)
    this.model.sidebarChanged()
  }

  private nameByFirstMessage(chat: SideChat, thread: ChatThread) {
    const said = thread.state.items.find((item) => item.content.kind === 'user')?.content
    const name = said?.kind === 'user' ? sideChatName(said.text) : ''
    if (name) this.rename(chat.id, name)
  }

  private rename(id: string, name: string) {
    const chat = this.get(id)
    if (!chat) return
    this.edit(id, { name })
    // Without it the chat keeps its name here, and has none on another device.
    void this.model.onlineLink?.request('session.title', { ...this.address(chat), title: sideTitle(chat.tag, name) }).catch(() => undefined)
  }

  // MARK: - Starting and ending one

  /**
   * Starts one from everything `bot`'s main chat knows, while it replies too: Hermes copies up to its last
   * finished turn. Throws, in words, when it couldn't.
   */
  async start(bot: Contact, about = ''): Promise<SideChat> {
    const tag = uuid().slice(0, 8).toLowerCase()
    const name = sideChatName(about)
    if (this.model.isDemo) {
      const chat: SideChat = { id: sideChatId(`demo-${tag}`), bot: bot.id, name, tag, startedAt: Date.now() }
      this.put([chat, ...this.chats])
      this.thread(chat.id)?.showDemoChat(new ThreadState())
      return chat
    }
    const link = this.model.onlineLink
    const main = this.model.existingThread(bot.id)
    const session = main?.sessionId
    if (!link || !main) throw new Error(errorWords.notConnected)
    if (!session) throw new Error(`${bot.name}’s chat is still loading. Try again in a moment.`)
    if (this.starting.has(bot.id)) throw new Error('A side chat is already starting.')
    this.starting.add(bot.id)
    this.changed()
    try {
      const made = await link.request('session.branch', { profile: profileOf(bot), session_id: session, title: sideTitle(tag, name) })
      const child = str(field(made, 'session_id'))
      if (child === undefined) throw new Error('Hermes didn’t start a side chat. Try again.')
      // The list has when it started, by the gateway's clock.
      const id = sideChatId(child)
      await this.read(bot, link).catch(() => undefined)
      if (!this.get(id)) this.put([{ id, bot: bot.id, name, tag, startedAt: Date.now() }, ...this.chats])
      return this.get(id)!
    } finally {
      this.starting.delete(bot.id)
      this.changed()
    }
  }

  /** Deletes one from Hermes for good. Throws, in words, when it couldn't. */
  async remove(id: string) {
    const chat = this.get(id)
    if (!chat) return
    if (!this.model.isDemo) {
      const link = this.model.onlineLink
      if (!link) throw new Error(errorWords.notConnected)
      if (this.threads.get(id)?.state.isRunning) throw new Error('It’s still replying. Stop the reply first, then delete it.')
      await link.request('session.delete', this.address(chat))
    }
    this.forget(id)
  }

  /** Its tab was closed. One you never wrote in has nothing to put away in Space. */
  putAway(id: string) {
    const chat = this.get(id)
    const thread = this.threads.get(id)
    if (!chat || chat.name || !thread || thread.phase !== 'ready' || thread.state.items.length > 0 || thread.outbox.length > 0 || !this.model.drafts.entry(id).isEmpty) return
    void this.remove(id).catch(() => undefined)
  }

  // MARK: - Add to Main Chat

  /** Has the Bot sum the side chat up, and sends that to the main chat as one message of yours. Throws, in words, when it couldn't; `false` when it's on its way already. */
  async addToMain(id: string): Promise<boolean> {
    const chat = this.get(id)
    const thread = this.thread(id)
    if (!chat || !thread || this.adding.has(id)) return false
    const main = this.model.thread(chat.bot)
    this.adding.add(id)
    this.changed()
    try {
      const summary = this.model.isDemo ? await demoSummary() : await this.summaryOf(thread)
      if (this.model.isDemo) main.send(addedMessage(chat, summary))
      else main.sendWhenAble(addedMessage(this.get(id) ?? chat, summary))
      this.edit(id, { addedAt: Date.now() })
      return true
    } finally {
      this.adding.delete(id)
      this.changed()
    }
  }

  private async summaryOf(thread: ChatThread): Promise<string> {
    if (thread.state.isRunning) throw new Error('It’s still replying. Add it once the reply is done.')
    const ended = thread.turnsEnded
    const from = thread.state.items.at(-1)?.id ?? -1
    const load = thread.transcriptLoad
    const sent = await thread.sendFromWidget(summaryPrompt)
    if (!sent.ok) throw new Error(sent.message ?? errorWords.notConnected)
    await new Promise<void>((resolve, reject) => {
      const look = () => {
        // Its connection went, or the chat was read again: what's new in it can't be told any more.
        const lost = thread.transcriptLoad !== load || !thread.isAttached
        if (!lost && (thread.turnsEnded === ended || thread.state.isRunning)) return
        stop()
        if (lost) reject(new Error('The connection went before the summary was done. Try again.'))
        else resolve()
      }
      const stop = thread.subscribe(look)
      look()
    })
    const said = thread.state.items.findLast((item) => item.id > from && item.content.kind === 'assistant')?.content
    const text = said?.kind === 'assistant' ? said.text.trim() : ''
    if (!text) throw new Error('The summary didn’t come. Try again.')
    return text
  }

  // MARK: - What Hermes has

  /** Reads a Bot's side chats again, once at a time. What's here stays when it can't. */
  refresh(bot: string): Promise<void> {
    const contact = this.model.contact(bot)
    const link = this.model.onlineLink
    if (!link || contact?.kind !== 'agent' || !contact.chatId) return Promise.resolve()
    const under = this.reading.get(bot)
    if (under) return under
    const read = this.read(contact, link)
      .catch(() => undefined)
      .finally(() => this.reading.delete(bot))
    this.reading.set(bot, read)
    return read
  }

  /** Every Bot's, one after another, once for each connection: one at work elsewhere may need you. */
  lookOnce() {
    if (this.lookedOn === this.model.connection) return
    this.lookedOn = this.model.connection
    void this.refreshAll()
  }

  private async refreshAll() {
    const { connection } = this.model
    for (const contact of [...this.model.contacts]) {
      if (this.model.connection !== connection) return
      await this.refresh(contact.id)
    }
  }

  /** Hermes says `sessions` of a Bot's changed, and they aren't its main chat. */
  changedElsewhere(bot: string, sessions: Iterable<string>) {
    const isFollowed = (session: string) => this.threads.get(sideChatId(session))?.isAttached === true
    if ([...sessions].every(isFollowed) || this.due.has(bot)) return
    this.due.set(
      bot,
      setTimeout(() => {
        this.due.delete(bot)
        void this.refresh(bot)
      }, changedDelayMs)
    )
  }

  private async read(bot: Contact, link: Link) {
    const before = new Set(this.of(bot.id).map((chat) => chat.id))
    const profile = profileOf(bot)
    const open = rows(field(await link.request('session.list', { profile, include_hidden: true, picker: true, limit: listLimit }), 'sessions'))
    // The ones nobody has open since Hermes started are in its other list.
    const closed = rows(field(await link.request('session.list', { profile, include_hidden: true, picker: true, limit: listLimit, scope: 'stored', query: sideTitlePrefix }), 'sessions'))
    const working: string[] = []
    const listed = new Map<string, SideChat>()
    for (const row of [...open, ...closed]) {
      const session = str(field(row, 'session_id'))
      const title = parseSideTitle(str(field(row, 'title')) ?? '')
      const started = num(field(row, 'started_at'))
      if (session === undefined || !title || started === undefined) continue
      const id = sideChatId(session)
      if (listed.has(id)) continue
      const known = this.get(id)
      const active = (num(field(row, 'last_active_at')) ?? 0) * 1000
      const line = str(field(row, 'last_reply'))
      const startedAt = started * 1000
      listed.set(id, {
        ...known,
        id,
        bot: bot.id,
        // One named here a moment ago, or while its rename didn't arrive.
        name: title.name || known?.name || '',
        tag: title.tag,
        startedAt,
        // Until something is said in it, both are the main chat's.
        ...(active > startedAt && active > (known?.lastActive ?? 0) ? { lastActive: active, ...(line ? { line } : {}) } : {})
      })
      if (bool(field(row, 'running')) === true) working.push(id)
    }
    const isWhole = open.length < listLimit && closed.length < listLimit
    const kept = this.of(bot.id).filter((chat) => !listed.has(chat.id) && !(isWhole && before.has(chat.id)))
    for (const id of before) if (isWhole && !listed.has(id)) this.letGo(id)
    this.put([...this.chats.filter((chat) => chat.bot !== bot.id), ...listed.values(), ...kept])
    // One at work may ask you something, so it's followed like a main chat.
    if (working.some((id) => !this.threads.has(id))) {
      for (const id of working) this.thread(id)
      this.model.attachChats()
    }
  }

  private address(chat: SideChat) {
    const bot = this.model.contact(chat.bot)
    return { profile: bot ? profileOf(bot) : chat.bot, session_id: sessionOfSideChat(chat.id) }
  }

  // MARK: - Keeping

  private put(chats: SideChat[]) {
    const next = chats.sort((left, right) => right.startedAt - left.startedAt)
    if (JSON.stringify(next) === JSON.stringify(this.chats)) return
    this.chats = next
    this.save()
    this.changed()
  }

  private edit(id: string, change: Partial<SideChat>) {
    this.put(this.chats.map((chat) => (chat.id === id ? { ...chat, ...change } : chat)))
  }

  private forget(id: string) {
    this.letGo(id)
    this.put(this.chats.filter((chat) => chat.id !== id))
  }

  /** What this device holds of one that's gone. */
  private letGo(id: string) {
    const thread = this.threads.get(id)
    this.threads.delete(id)
    this.contacts.delete(id)
    this.onScreen.delete(id)
    void thread?.release()
    this.model.drafts.forget(id)
    this.model.events.emit('sideChatGone', id)
    this.model.events.emit('alertsCleared', id)
    if (this.waiting.delete(id)) this.model.sidebarChanged()
  }

  /** A Bot renamed on the gateway keeps its side chats; a Bot that's gone took them with it. */
  moveBot(from: string, to: string) {
    // Their sessions are open under the old name; they open again under the new one.
    for (const chat of this.of(from)) void this.threads.get(chat.id)?.release()
    this.put(this.chats.map((chat) => (chat.bot === from ? { ...chat, bot: to } : chat)))
  }

  forgetBot(bot: string) {
    for (const chat of this.of(bot)) this.forget(chat.id)
  }

  /** Another window's list, while this one is open. Returns the way to stop. */
  follow(): () => void {
    const stop = local.onChange(sideChatsKey(this.model.id), () => {
      this.load()
      this.changed()
    })
    return () => {
      stop()
      for (const timer of this.due.values()) clearTimeout(timer)
      this.due.clear()
    }
  }

  private load() {
    const kept = local.getJSON<unknown>(sideChatsKey(this.model.id), [])
    this.chats = Array.isArray(kept) ? kept.filter(isKept) : []
  }

  private save() {
    if (!this.model.isDemo) local.setJSON(sideChatsKey(this.model.id), this.chats.length ? this.chats : undefined)
  }

  /** The demo's. */
  showDemo(chats: Array<{ chat: SideChat; state: ThreadState }>) {
    this.put(chats.map(({ chat }) => chat))
    for (const { chat, state } of chats) this.thread(chat.id)?.showDemoChat(state)
  }
}

function isKept(value: unknown): value is SideChat {
  if (typeof value !== 'object' || value === null) return false
  const { id, bot, name, tag, startedAt } = value as Partial<SideChat>
  return typeof id === 'string' && isSideChatId(id) && typeof bot === 'string' && typeof name === 'string' && typeof tag === 'string' && typeof startedAt === 'number'
}

const demoSummary = () => new Promise<string>((resolve) => setTimeout(resolve, 1500, 'We compared the two, and the shorter one won. Nothing is left to do.'))

GatewayStore.onWipe((gatewayId) => local.setJSON(sideChatsKey(gatewayId), undefined))
