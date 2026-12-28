/**
 * Where the page's code was while its window answered nothing, for the log. The page can't say it
 * itself, so the main process asks Chromium, once a second.
 *
 * A place is `render index-B1c2.js:1:2345`: the name and spot in the built file, which the source
 * map of the same commit's build turns into a line of ours. Never an address or what's on screen.
 */
const everyMs = 1_000
const mostLooks = 10
const mostPlaces = 3
const mostCallers = 6

/** Chromium gives no stack unless its switch is on and the page's own headers allow it (`frontDoor.ts`). */
export const stackFeature = 'DocumentPolicyIncludeJSCallStacksInCrashReports'
export const stackPolicy = 'include-js-call-stacks-in-crash-reports'

/** The innermost first. */
export function placesIn(stack: string): string[] {
  return stack.split('\n').flatMap((line) => {
    const [, name, address, row, column] = /^\s*at (?:(.+?) \()?(\S+?):(\d+):(\d+)\)?$/.exec(line) ?? []
    if (!address) return []
    const file = /^https?:\/\/127\.0\.0\.1:\d+\/(?:[^?#]*\/)?([\w.-]+\.js)$/.exec(address)?.[1] ?? 'elsewhere'
    return [`${name && /^[\w$.<> ]{1,40}$/.test(name) ? name : 'unnamed'} ${file}:${row}:${column}`]
  })
}

type Fields = Record<string, string | number>

/** Looks from when a window freezes until it answers. A new place is said when it's found: the app may be ended before the last look. */
export class Freeze {
  private readonly seen = new Set<string>()
  private looks = 0
  private inCode = 0
  /** Chromium answers only from running code, so an answer that's missing says it's drawing, or waiting. */
  private isAsking = false
  private timer: ReturnType<typeof setInterval> | null = null

  constructor(
    private readonly ask: () => Promise<string | void>,
    private readonly say: (event: 'frozen_in' | 'frozen_looks', fields: Fields) => void,
    every = everyMs
  ) {
    this.look()
    this.timer = setInterval(() => (this.looks < mostLooks ? this.look() : this.end()), every)
  }

  private look() {
    this.looks += 1
    if (this.isAsking) return
    this.isAsking = true
    this.ask().then(
      (stack) => {
        this.isAsking = false
        if (this.timer) this.found(placesIn(stack ?? ''))
      },
      () => (this.isAsking = false)
    )
  }

  private found(places: string[]) {
    if (places.length === 0) return
    this.inCode += 1
    const key = places.slice(0, 2).join()
    if (this.seen.has(key) || this.seen.size >= mostPlaces) return
    this.seen.add(key)
    this.say('frozen_in', Object.fromEntries(places.slice(0, mostCallers).map((place, index) => [index === 0 ? 'at' : `from_${index}`, place])))
  }

  end() {
    if (!this.timer) return
    clearInterval(this.timer)
    this.timer = null
    this.say('frozen_looks', { looks: this.looks, in_code: this.inCode })
  }
}
