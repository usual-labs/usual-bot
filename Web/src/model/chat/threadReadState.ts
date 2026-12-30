/**
 * Mark as Unread and Read, reads from other devices, and where opening the chat goes. A mixin of
 * `ChatThread`.
 */
import type { GatewayEvent } from '@vendor/hermes/gateway-events'
import type { ChatThread } from '@/model/chat/ChatThread'
import { findReturnPoint, isReturnPointLine, newestDate, type NewLine, newsKinds, type ReadableItem, returnPointFor } from '@/model/chat/readState'
import { itemText } from '@/model/chat/transcriptItem'
import { watch } from '@/model/watch/watch'

/** The kinds of load that can settle a chat's opening (`placeLineAfterLoad`), as diagnostics name them. */
export type OpeningLoad = 'attach' | 'catch_up' | 'reload' | 'resume'

/** Kinds that count as unread news in a Bot's chat. */
const isNews = (item: ReadableItem) => newsKinds.has(item.kind)

export class ThreadReadState {
  /** Marked unread, here or on another device: shown unread, with no count unless replies came. */
  get isMarkedUnread(): boolean {
    return (this as unknown as ChatThread).markedUnreadAt !== null
  }

  /**
   * Where opening the chat goes now (`NewLineKeeper.opening`), whichever comes first: the view opening
   * it or the chat counting as looked at. `null` with Mark as Unread's message to go to.
   */
  get openingLine(): NewLine | null {
    const thread = this as unknown as ChatThread
    if (thread.returnPoint && findReturnPoint(thread.returnPoint, thread.readableItems()) !== null) return null
    return thread.newLines.opening(thread.unreadCount, thread.lastViewed)
  }

  /** When the newest message that counts as unread arrived: a reply or a background task's answer. */
  get newestUnreadable(): number | null {
    const items = (this as unknown as ChatThread).readableItems()
    for (let index = items.length - 1; index >= 0; index--) {
      if (items[index].kind === 'assistant' || items[index].kind === 'background') return items[index].date ?? null
    }
    return null
  }

  /** The transcript as read state sees it. */
  readableItems(this: ChatThread): ReadableItem[] {
    const items = this.state.items
    if (this.readable?.items !== items) {
      this.readable = { items, list: items.map((item) => ({ id: item.id, kind: item.content.kind, text: itemText(item.content), date: item.date })) }
    }
    return this.readable.list
  }

  /** One message as read state sees it, older ones (`threadEarlier.ts`) included. */
  readableItem(this: ChatThread, itemId: number): ReadableItem | null {
    const item = this.state.all.find((each) => each.id === itemId)
    return item ? { id: item.id, kind: item.content.kind, text: itemText(item.content), date: item.date } : null
  }

  /** The chat came on screen, or left it (`isVisible`). */
  visibilityChanged(this: ChatThread, was: boolean) {
    if (!this.isVisible) {
      if (!was) return
      this.newLines.wentOffScreen()
      this.dropOpening()
      return
    }
    if (!was) {
      this.newLines.cameOnScreen(this.unreadCount, this.lastViewed)
      this.readBeforeLoad = this.readSoFar()
      this.readElsewhere = false
      watch('chat.shown', { attached: this.isAttached, unread: this.unreadCount, line: this.newLines.placed, running: this.state.isRunning })
    }
    this.markViewed()
    this.fadeNotices()
    this.comeBackInDemo()
  }

  /**
   * What counts as read by the load that settles the opening. Attached, one still comes when the
   * link turns out to be dead (`comeBack.ts`), and only what isn't here yet can be new in it: with a
   * line placed already, nothing moves it.
   */
  readSoFar(this: ChatThread): number | null {
    if (this.lastViewed === null) return Number.POSITIVE_INFINITY
    if (!this.isAttached) return this.lastViewed
    return this.newLines.placed ? null : Math.max(this.lastViewed, newestDate(this.readableItems()))
  }

  /** The app is on screen again with this chat in it: it goes to the first of what came meanwhile. */
  cameBack(this: ChatThread) {
    if (!this.newLines.placed) return
    this.lineLoads += 1
    this.changed()
  }

  /**
   * Another chat took this one's place, or its window closed: the NEW line goes while this chat is
   * hidden. Looking away (the page hidden, another window in front) is `isVisible` going false
   * without this. Still on screen in a window of its own, the line stays.
   */
  left(this: ChatThread) {
    if (this.isVisible) return
    this.newLines.left()
    this.changed()
  }

  /** Ends the opening before a load settles it: you did something that makes the end yours. */
  dropOpening(this: ChatThread) {
    this.readBeforeLoad = null
  }

  /** Mark as Unread. Stays until you open the chat again, even while it's on screen, and opening it goes back to `item` in this app. */
  markUnread(this: ChatThread, item?: ReadableItem | null) {
    this.markedUnreadAt = Date.now()
    this.returnPoint = returnPointFor(item)
    this.sidebarChanged()
  }

  /** Mark as Read: nothing in the chat counts as unread any more, here or, through the gateway, on your other devices. */
  markRead(this: ChatThread) {
    this.markedUnreadAt = null
    this.returnPoint = null
    this.markViewed()
  }

  /**
   * The chat was opened: a mark goes, and the message it was marked from, if it's still there, is
   * where to show. Coming back to a page that already shows it isn't opening it. `again`: opened in a
   * window of its own beside the one that shows it, which keeps the line it had.
   */
  opened(this: ChatThread, again = false): ReadableItem['id'] | null {
    const target = this.returnPoint ? findReturnPoint(this.returnPoint, this.readableItems()) : null
    this.newLines.opened(target === null ? null : this.returnPoint, this.unreadCount, this.lastViewed, again)
    this.returnPoint = null
    if (this.isMarkedUnread) {
      this.markedUnreadAt = null
      if (this.isVisible) this.markViewed()
      else this.sidebarChanged()
    } else {
      this.changed()
    }
    return target
  }

  /** The chat on screen picked again in the sidebar: for one marked unread, that's opening it. Otherwise nothing, as opening it again would clear its NEW line. */
  openedAgain(this: ChatThread) {
    if (this.isMarkedUnread) this.opened()
  }

  /** A chat marked unread stays so while on screen; opening it again (`opened`) reads it. */
  markViewed(this: ChatThread) {
    this.lastViewed = Date.now()
    this.unreadCount = 0
    if (!this.isMarkedUnread) this.context.wasRead()
    this.sidebarChanged()
  }

  /**
   * The load that settles the opening: the first since the chat came on screen unattached that isn't
   * undone. Replies in it newer than the read time the chat had then are new, though coming on screen
   * marked them read, and the NEW line goes above the first: shown from a copy that lacked them (a
   * notification tapped, a cold start), the chat had no line and opened at the end. Only you end the
   * opening sooner: a reply you watched arrive, a message you sent, or leaving the chat (`dropOpening`).
   * `lineLoads` counts the loads that leave a line, which the chat then opens at.
   */
  placeLineAfterLoad(this: ChatThread, load: OpeningLoad) {
    const since = this.readBeforeLoad
    if (since === null || !this.isVisible) return
    this.readBeforeLoad = null
    if (isReturnPointLine(this.newLine)) return
    const news = this.readableItems().filter((item) => isNews(item) && (item.date ?? 0) > since).length
    this.newLines.cameOnScreen(news, since)
    if (this.newLines.placed) this.lineLoads += 1
    watch('chat.line', { load, news, placed: this.newLines.placed })
  }

  /**
   * A catch-up whose replayed rows would open the chat, though the read time it would compare them
   * with came from a read on another device since the link went: they're dated as they arrive, not
   * when they were said, so some may be what was read there. The full load decides.
   */
  opensOnReplayedDates(this: ChatThread, missed: GatewayEvent[]): boolean {
    const since = this.readBeforeLoad
    if (!this.isVisible || missed.length === 0 || since === null || since === Number.POSITIVE_INFINITY) return false
    if (this.detachedAt === null || (since <= this.detachedAt && !this.readElsewhere) || isReturnPointLine(this.newLine)) return false
    return this.readableItems().some((item) => isNews(item) && (item.date ?? 0) > since)
  }

  /** The gateway's read time is 0: marked unread on another device. Leaves the count alone, as Hermes gives none. */
  adoptUnread(this: ChatThread) {
    this.unreadOnGateway = true
    if (this.markedUnreadAt === null) {
      this.markedUnreadAt = Date.now()
      this.sidebarChanged()
    }
  }

  /** The chat was read up to `date` (ms) on another device: what came before it stops counting as unread here, and a mark made before then goes. */
  adoptRead(this: ChatThread, date: number) {
    this.unreadOnGateway = false
    this.readOnGateway = Math.max(this.readOnGateway ?? 0, date)
    if (this.markedUnreadAt !== null && date > this.markedUnreadAt) {
      this.markedUnreadAt = null
      this.returnPoint = null
    }
    // Read there before the load lands: no line above what was read.
    if (this.readBeforeLoad !== null && date > this.readBeforeLoad) {
      this.readBeforeLoad = date
      this.readElsewhere = true
    }
    if (date > (this.lastViewed ?? 0)) {
      this.lastViewed = date
      const newer = this.readableItems().filter((item) => isNews(item) && (item.date ?? 0) > date)
      this.unreadCount = Math.min(this.unreadCount, newer.length)
    }
    this.sidebarChanged()
  }
}
