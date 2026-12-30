/**
 * How much a gateway sends, for the app's log: a call that took long may have been slow to work out or
 * just large. Counted in characters as they come off the socket, before anything reads them.
 */
import { isWatched, Tally, watch } from '@/model/watch/watch'

/** Smaller replies get no line of their own: they're only in the total. */
const largeChars = 10 * 1024
/** A reply starts with its ID. Not looked for further in, where an ID could be anything's. */
const replyId = /^\s*\{\s*(?:"jsonrpc"\s*:\s*"2\.0"\s*,\s*)?"id"\s*:\s*"([^"]{1,40})"/

const kb = (chars: number) => Math.round(chars / 1024)

export class ReplySizes {
  private readonly methods = new Map<string, string>()
  private readonly total = new Tally('link.received')
  private chars = 0

  asked(id: string, method: string) {
    if (isWatched()) this.methods.set(id, method)
  }

  arrived(data: unknown) {
    if (!isWatched() || typeof data !== 'string') return
    this.total.add('frames')
    // Whole kilobytes, with what's left over kept for the next.
    this.chars += data.length
    const whole = Math.floor(this.chars / 1024)
    this.chars -= whole * 1024
    if (whole > 0) this.total.add('kb', whole)
    this.total.most('largest_kb', kb(data.length))
    const id = replyId.exec(data.slice(0, 120))?.[1]
    if (id === undefined) return
    const method = this.methods.get(id)
    this.methods.delete(id)
    if (method !== undefined && data.length >= largeChars) watch('reply.large', { method, kb: kb(data.length) })
  }

  /** The socket is gone, and what it was asked with it. */
  reset() {
    this.methods.clear()
    this.total.flush()
  }
}
