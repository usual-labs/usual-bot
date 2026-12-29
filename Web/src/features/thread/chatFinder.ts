/**
 * Finding and jumping within the open chat or room. Find (⌥⌘F on a Mac, Ctrl+Alt+F elsewhere: ⌘F is the
 * browser's), your own messages, a quote's original and back, and the pinned messages. One per pane
 * (`ConversationFrame`). Every jump goes the way a search result's does (`Transcript`'s `target`), so it's
 * shown and kept built the same way, and outlined unless Find marks it (`outlines`). It reaches only what's loaded, but for a pin, which older
 * messages are loaded to get to.
 *
 * ChatRail.tsx's rail (Labs, wide pages) and GoToSheet.tsx (a phone) jump through it too.
 */
import { createContext, useContext, useEffect, useSyncExternalStore } from 'react'
import { announce } from '@/components/announce'
import type { FindEarlier } from '@/model/chat/threadEarlier'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import { type PinnedMessage, pinItemId } from '@/model/chat/pinnedMessage'
import { Observable } from '@/model/observable'
import { ChatFindIndex, quoteOriginal } from '@/model/search/chatFind'
import { FindPhrase } from '@/model/search/findPhrase'

export type FindMark = 'match' | 'current'

export class ChatFinder extends Observable {
  /** The find bar is open. */
  isFinding = false
  query = ''
  /** The items that hold the phrase (`FindPhrase`), newest first. */
  matches: number[] = []
  /** Which of `matches` is shown, from 0 (the newest). */
  current = 0
  /** Goes up when the shortcut asks for the field again while the bar is open. */
  focusRequests = 0
  /** A jump for the conversation to take (`jumpTaken`). */
  jump: number | null = null
  /** Your message a quote was followed from, to go back to. */
  back: number | null = null
  /** What the way back says. */
  backLabel = ''
  /** A line saying a jump couldn't happen, for a moment. */
  notice: string | null = null
  /** Which pin the pinned bar shows, from 0 (the one pinned last). */
  pinShown = 0

  /** The chat's items as they are now; the conversation sets it. */
  items: () => readonly TranscriptItem[] = () => []
  /** Whether that's all of the chat; rooms read their whole log. */
  hasAll: () => boolean = () => true
  /** Gets to older messages that aren't loaded. Absent in rooms, which load whole. */
  reach: FindEarlier | null = null
  private index = new ChatFindIndex()
  private marked = new Set<number>()
  /** Where the last jump went: your previous and next messages count from there. */
  private cursor: number | null = null
  private soon: ReturnType<typeof setTimeout> | null = null
  /** The newest match is waiting to be shown once typing pauses (`queryChanged`). */
  private showsSoon = false
  private noticeEnds: ReturnType<typeof setTimeout> | null = null

  // MARK: Find

  open() {
    this.focusRequests += 1
    if (!this.isFinding) {
      this.isFinding = true
      this.refresh(false)
    }
    this.changed()
  }

  close() {
    this.cancelSoon()
    if (!this.isFinding && this.query === '') return
    this.isFinding = false
    this.query = ''
    this.matches = []
    this.marked = new Set()
    this.current = 0
    this.changed()
  }

  /** The query changed: the count follows at once, and the chat moves once typing pauses. */
  setQuery(query: string) {
    this.query = query
    this.refresh(false)
    this.cancelSoon()
    this.showsSoon = this.matches.length > 0
    if (this.showsSoon) {
      this.soon = setTimeout(() => {
        this.soon = null
        this.showsSoon = false
        this.showCurrent()
      }, 300)
    }
    this.changed()
  }

  /** The chat changed under the bar: the same match stays current when it's still there. */
  itemsChanged() {
    if (!this.isFinding) return
    this.refresh(true)
    this.changed()
  }

  /** The next match further back (`1`, Return) or forward (`-1`, ⇧Return), wrapping round. */
  step(by: number) {
    if (!this.matches.length) return
    this.cancelSoon()
    // Return straight after typing shows the match it was about to, not the one after.
    if (this.showsSoon) this.showsSoon = false
    else this.current = (((this.current + by) % this.matches.length) + this.matches.length) % this.matches.length
    this.showCurrent()
  }

  /** Whether `item` holds the phrase found; the current match is told apart. */
  mark(item: number): FindMark | null {
    if (!this.isFinding || !this.marked.has(item)) return null
    return this.matches[this.current] === item ? 'current' : 'match'
  }

  /** Whether a jump to `item` outlines it for a moment. Not the match Find shows, which its bright words and the bar beside it already mark. */
  outlines(item: number): boolean {
    return this.mark(item) !== 'current'
  }

  /** "3 of 12", "No matches", or nothing while the query is too short. */
  get countText(): string {
    if (FindPhrase.parse(this.query) === null) return ''
    if (!this.matches.length) return 'No matches'
    return `${this.current + 1} of ${this.matches.length}`
  }

  /** Finds again; `keeping` stays on the match shown, otherwise it starts at the newest. */
  private refresh(keeping: boolean) {
    const shown = keeping ? (this.matches[this.current] ?? null) : null
    this.matches = this.index.matches(this.query, this.items())
    this.marked = new Set(this.matches)
    const index = shown === null ? -1 : this.matches.indexOf(shown)
    this.current = index < 0 ? 0 : index
  }

  private showCurrent() {
    const item = this.matches[this.current]
    if (item !== undefined) this.go(item)
    else this.changed()
  }

  private cancelSoon() {
    if (this.soon) clearTimeout(this.soon)
    this.soon = null
  }

  // MARK: Jumps

  /** Shows `item`. */
  go(item: number) {
    this.cursor = item
    this.jump = item
    this.changed()
  }

  /** The conversation took the jump. */
  jumpTaken() {
    if (this.jump === null) return
    this.jump = null
    this.changed()
  }

  /** Your message before (`-1`) or after (`1`) the last place a jump went; from the end when nothing has jumped yet. `false` when there's none that way. */
  stepYours(by: number): boolean {
    // By place in the chat, not ID: a prompt from another device or the queue can have a newer ID than the reply after it.
    const items = this.items()
    const yours = items.flatMap((item, index) => (item.content.kind === 'user' ? [index] : []))
    const from = this.cursor === null ? -1 : items.findIndex((item) => item.id === this.cursor)
    let target: number | undefined
    if (from >= 0) target = by < 0 ? yours.filter((index) => index < from).pop() : yours.find((index) => index > from)
    else target = by < 0 ? yours[yours.length - 1] : undefined
    if (target === undefined) {
      this.say(by < 0 ? 'No earlier message of yours is loaded here.' : 'No later message of yours.')
      return false
    }
    this.go(items[target].id)
    return true
  }

  /** Follows a quote in your message `from` to the message it came from, and offers the way back. */
  followQuote(quote: string, from: number | null) {
    const original = quoteOriginal(quote, from, this.items())
    if (original === null) return this.say('The quoted message isn’t loaded here.')
    this.back = from
    this.backLabel = 'Back to your message'
    this.go(original)
  }

  /** Back to the message a quote was followed from. */
  goBack() {
    const back = this.back
    if (back === null) return
    this.back = null
    this.go(back)
  }

  dropBack() {
    if (this.back === null) return
    this.back = null
    this.changed()
  }

  /** Shows a pin, or says it isn't loaded here. */
  goToPin(pin: PinnedMessage) {
    const item = pinItemId(pin, this.items())
    if (item !== null) return this.go(item)
    const missing = 'That pinned message isn’t loaded here.'
    if (!this.reach || this.hasAll()) return this.say(missing)
    this.say('Finding the pinned message…')
    void this.reach((items) => pinItemId(pin, items), { since: pin.date }).then((found) => {
      if (found === null) this.say(missing)
      else this.go(found)
    })
  }

  showNextPin(count: number) {
    this.pinShown = count === 0 ? 0 : (this.pinShown + 1) % count
    this.changed()
  }

  resetPinShown() {
    if (this.pinShown === 0) return
    this.pinShown = 0
    this.changed()
  }

  /** Says `text` for a few seconds, and to screen readers. */
  say(text: string) {
    this.notice = text
    announce(text)
    if (this.noticeEnds) clearTimeout(this.noticeEnds)
    this.noticeEnds = setTimeout(() => {
      this.noticeEnds = null
      this.notice = null
      this.changed()
    }, 3000)
    this.changed()
  }

  /** The pane went away. */
  dispose() {
    this.cancelSoon()
    if (this.noticeEnds) clearTimeout(this.noticeEnds)
  }
}

/** The open chat's or room's finder, for its messages to mark matches and follow quotes. */
export const ChatFinderContext = createContext<ChatFinder | null>(null)

export function useChatFinder(): ChatFinder | null {
  return useContext(ChatFinderContext)
}

/** Hands the conversation's items to the pane's finder, which reads them when it finds or jumps, and finds again as they change. */
export function useFinding(contactId: string, items: readonly TranscriptItem[], hasAll: () => boolean, reach: FindEarlier | null = null): ChatFinder | null {
  const finder = useChatFinder()
  if (finder) {
    // Not observed: the finder asks when it finds or jumps.
    finder.items = () => items
    finder.hasAll = hasAll
    finder.reach = reach
  }
  useEffect(() => {
    finder?.itemsChanged()
  }, [finder, items])
  useFinderLoaded(contactId, finder)
  return finder
}

/** Makes `finder` the one `useLoadedFinder` gives for `contactId`, while its conversation is there. */
export function useFinderLoaded(contactId: string, finder: ChatFinder | null) {
  useEffect(() => {
    if (!finder) return
    loaded.set(contactId, finder)
    loadedChanged()
    return () => {
      if (loaded.get(contactId) !== finder) return
      loaded.delete(contactId)
      loadedChanged()
    }
  }, [finder, contactId])
}

// The finders of loaded conversations, for Find in Chat in menus, on a profile and in the palette, which sit
// outside the conversation. One gateway shows at a time, so a chat's ID names it.
const loaded = new Map<string, ChatFinder>()
const loadedListeners = new Set<() => void>()
function loadedChanged() {
  for (const listener of loadedListeners) listener()
}
function subscribeLoaded(listener: () => void) {
  loadedListeners.add(listener)
  return () => {
    loadedListeners.delete(listener)
  }
}

/** The finder of `contactId`'s conversation once it has loaded; `null` before. */
export function useLoadedFinder(contactId: string | null): ChatFinder | null {
  return useSyncExternalStore(subscribeLoaded, () => (contactId === null ? null : (loaded.get(contactId) ?? null)))
}

/** The jump the finder asks the conversation to take, if any. */
export function useFinderJump(finder: ChatFinder | null): number | null {
  return useSyncExternalStore(finder?.subscribe ?? noSubscribe, () => finder?.jump ?? null)
}

const noSubscribe = () => () => undefined
