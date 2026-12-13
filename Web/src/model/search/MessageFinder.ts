/**
 * Port of the search half of UsualUI/RootView.swift (`show(_ hit:)`, `stopFinding`): opening a
 * search result. A message already loaded opens at once; one the gateway found in older history
 * opens its chat, loads it, then jumps, with a notice over the chat meanwhile (`FindingNotice`).
 */
import { Observable } from '@/model/observable'
import type { MessageSearcher } from '@/model/search/MessageSearcher'
import type { MessageHit } from '@/model/search/messageSearch'

export type FindingState = { kind: 'finding' } | { kind: 'unavailable'; reason: string }

export class MessageFinder extends Observable {
  /** The chat being loaded to find a message, while it is. */
  contactId: string | null = null
  state: FindingState | null = null
  /** Moves on every new search result opened, so an old one never jumps. */
  private token = 0
  private timer: ReturnType<typeof setTimeout> | null = null

  /**
   * Opens `hit`: `jump(itemId)` goes to the message in its chat. For a message the gateway found,
   * the caller has already opened the chat; this loads it and jumps once it's found.
   */
  async show(hit: MessageHit, searcher: MessageSearcher, jump: (itemId: number) => void) {
    this.stop()
    if (hit.itemId !== null) return jump(hit.itemId)
    const token = this.token
    this.contactId = hit.contactId
    this.state = { kind: 'finding' }
    this.changed()
    const location = await searcher.locate(hit, () => token !== this.token)
    if (token !== this.token) return
    if (location.kind === 'item') {
      this.reset()
      jump(location.itemId)
      return
    }
    this.state = { kind: 'unavailable', reason: location.reason }
    this.changed()
    // Long enough to read; Dismiss or another chat clears it sooner.
    this.timer = setTimeout(() => {
      if (token === this.token) this.stop()
    }, 8000)
  }

  /** Stops looking, and takes the notice away: Dismiss, or another chat opened. */
  stop() {
    this.token += 1
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    if (this.state !== null) this.reset()
  }

  private reset() {
    this.contactId = null
    this.state = null
    this.changed()
  }
}
