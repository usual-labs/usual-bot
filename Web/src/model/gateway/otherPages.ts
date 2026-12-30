/**
 * The other pages of Usual Bot open in this app or app: tabs, and chats in windows of their own. The
 * Mac app has one model for all its windows (`windowChats`, `keyChatWindow`); here each page has its own,
 * so they tell each other the four things that have to agree: which one is in front, the chat each one
 * shows, when you last used one of them, and whether it's you who took over a Bot's computer in another.
 * Without this a chat in its own window notified twice and counted as unread in the sidebar.
 *
 * `start` is the page's to call; the iPhone app has one page, and nothing here does anything.
 */
import { uuid } from '@/gateway/json'
import { idleSeconds } from '@/lib/idle'
import { page } from '@/lib/page'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { Observable } from '@/model/observable'

/** What a page says about itself. */
interface Said {
  from: string
  is: 'here'
  /** A chat in a window of its own. */
  isOwn: boolean
  isFront: boolean
  /** The chat you're reading in it (`chatKey`). */
  reading: string | null
  /** When you last used it (ms). */
  usedAt: number
  /** Who the page is to the Bots' computers it watches (`viewerHash`, which gives no control away). */
  viewers?: string[]
}

type Message =
  | Said
  /** A page opened: the others say what they are. */
  | { from: string; is: 'new' }
  | { from: string; is: 'gone' }
  /** A chat's own window asks a main page to open an address. */
  | { from: string; is: 'open'; to: string; path: string }

/** The channel the pages talk on: `BroadcastChannel`, or a test's. */
export interface PageChannel {
  say(message: unknown): void
  onHeard(handler: (message: unknown) => void): void
  close(): void
}

export const chatKey = (gatewayId: string, contactId: string) => `${gatewayId}\n${contactId}`

/** Said again this often while a chat is read, and otherwise: a browser slows a hidden tab's timers to one a minute. */
const readingEveryMs = 10_000
const quietEveryMs = 60_000
/** Not heard for longer, a page crashed or was put to sleep: it isn't read, and it alerts nobody. */
const readsForMs = 25_000
const livesForMs = 150_000

export class OtherPages extends Observable {
  isOwn = false
  private channel: PageChannel | null = null
  private readonly known = new Map<string, Said & { heardAt: number }>()
  private now: Omit<Said, 'from' | 'is' | 'isOwn' | 'viewers'> = { isFront: false, reading: null, usedAt: 0 }
  private viewers: string[] = []
  private saidAt = 0
  private readonly openers = new Set<(path: string) => void>()

  constructor(private readonly id: string = uuid()) {
    super()
  }

  start(isOwn: boolean, channel: PageChannel | null = browserChannel()) {
    this.isOwn = isOwn
    if (!channel) return
    this.channel = channel
    channel.onHeard((message) => this.heard(message as Message))
    channel.say({ from: this.id, is: 'new' } satisfies Message)
    this.sayHere()
  }

  /** The page is going away. */
  stop() {
    this.channel?.say({ from: this.id, is: 'gone' } satisfies Message)
    this.channel?.close()
    this.channel = null
    this.known.clear()
  }

  /** What this page shows now; said to the others when it changed, and now and then so they know it's there. */
  tell(isFront: boolean, reading: string | null, usedAt: number) {
    const isSame = this.now.isFront === isFront && this.now.reading === reading
    this.now = { isFront, reading, usedAt }
    if (isSame && Date.now() - this.saidAt < (isFront || reading !== null ? readingEveryMs : quietEveryMs)) return
    this.sayHere()
  }

  /** This page watches a Bot's computer as `hash`, no longer as `before`. */
  watches(hash: string, before: string | null) {
    this.viewers = [...this.viewers.filter((viewer) => viewer !== before && viewer !== hash), hash]
    this.sayHere()
  }

  /** Whoever has a Bot's computer as `hash` is you, in another page. */
  isYou(hash: string): boolean {
    // A tab from before an update says none.
    return this.others.some((page) => page.viewers?.includes(hash) === true)
  }

  private get others(): Said[] {
    const since = Date.now() - livesForMs
    return [...this.known.values()].filter((page) => page.heardAt > since)
  }

  /** Those with someone at them, as they said a moment ago. */
  private get used(): Said[] {
    const since = Date.now() - readsForMs
    return [...this.known.values()].filter((page) => page.heardAt > since)
  }

  /** A main page is open, which says what Bots do and has the Dock's count. */
  get hasMain(): boolean {
    return this.others.some((page) => !page.isOwn)
  }

  get anotherIsFront(): boolean {
    return this.used.some((page) => page.isFront)
  }

  /** You're reading this chat in another page. */
  isReading(gatewayId: string, contactId: string): boolean {
    const key = chatKey(gatewayId, contactId)
    return this.used.some((page) => page.reading === key)
  }

  /** The chats of a gateway you're reading in other pages. */
  readingOn(gatewayId: string): string[] {
    return this.used.flatMap(({ reading }) => (reading?.startsWith(chatKey(gatewayId, '')) ? [reading.slice(gatewayId.length + 1)] : []))
  }

  /** Seconds since you last used any of the pages: `here` for this one's. */
  idleSeconds(here: number, now = Date.now()): number {
    return this.used.reduce((idle, page) => Math.min(idle, Math.max(0, Math.floor((now - page.usedAt) / 1000))), here)
  }

  /** Asks the main page used last to open `path`. `false` when there's none. */
  openInMain(path: string): boolean {
    const [main] = this.others.filter((page) => !page.isOwn).sort((a, b) => b.usedAt - a.usedAt)
    if (!main || !this.channel) return false
    this.channel.say({ from: this.id, is: 'open', to: main.from, path } satisfies Message)
    return true
  }

  onOpen(handler: (path: string) => void): () => void {
    this.openers.add(handler)
    return () => void this.openers.delete(handler)
  }

  private sayHere() {
    this.saidAt = Date.now()
    this.channel?.say({ from: this.id, is: 'here', isOwn: this.isOwn, viewers: this.viewers, ...this.now } satisfies Message)
  }

  private heard(message: Message) {
    if (!message || message.from === this.id) return
    switch (message.is) {
      case 'new':
        return this.sayHere()
      case 'gone':
        if (this.known.delete(message.from)) this.changed()
        return
      case 'here': {
        const before = this.known.get(message.from)
        this.known.set(message.from, { ...message, heardAt: Date.now() })
        // When it was last used is read as it's asked.
        if (before?.isFront !== message.isFront || before.reading !== message.reading || before.isOwn !== message.isOwn) this.changed()
        return
      }
      case 'open':
        if (message.to === this.id) this.openers.forEach((open) => open(message.path))
    }
  }
}

/** A channel between this app's pages; the iPhone has one page, and none. */
export function browserChannel(name = 'usualbot.pages'): PageChannel | null {
  if (typeof BroadcastChannel === 'undefined') return null
  const channel = new BroadcastChannel(name)
  return {
    say: (message) => channel.postMessage(message),
    onHeard: (handler) => {
      channel.onmessage = (event) => handler(event.data)
    },
    close: () => channel.close()
  }
}

export const otherPages = new OtherPages()

const lookEveryMs = 5_000

/** Tells the other pages what this one shows of `model`, and takes a chat you're reading in one of them as read here. Returns the way to stop. */
export function followOtherPages(model: GatewayModel, pages: OtherPages = otherPages): () => void {
  const read = () => {
    model.setAnotherInFront(pages.anotherIsFront)
    for (const id of pages.readingOn(model.id)) {
      const thread = model.existingThread(id)
      // Marked unread, it stays so until you open it, as it does on screen.
      if (thread && thread.unreadCount > 0 && !thread.isMarkedUnread) thread.adoptRead(Date.now())
      const room = model.rooms.get(id)
      if (room && room.unreadCount > 0) room.markViewed()
    }
  }
  const tell = () => {
    const shown = model.visibleContactId
    pages.tell(page.isFocused, shown !== null && model.isShown(shown) ? chatKey(model.id, shown) : null, Date.now() - idleSeconds() * 1000)
    read()
  }
  const stops = [model.subscribe(tell), pages.subscribe(read), page.onFocus(tell), page.onVisibility(tell)]
  const timer = setInterval(tell, lookEveryMs)
  tell()
  return () => {
    clearInterval(timer)
    stops.forEach((stop) => stop())
    pages.tell(false, null, 0)
    model.setAnotherInFront(false)
  }
}
