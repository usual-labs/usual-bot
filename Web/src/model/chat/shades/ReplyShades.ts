/**
 * Which sentences of the long replies on screen matter (Settings › Labs). Each reply is asked about once,
 * the newest first, and its levels are kept on this device: a letter a sentence, under a number made from the
 * reply's words, so nothing of what was said is kept here. A reply that can't be scored shows as it is.
 */
import type { ScoringAnswers, ScoringRequest, ScoringService } from '@shared/scoring'
import { api } from '@/api'
import { ApiFailure } from '@/gateway/apiFailure'
import { local } from '@/lib/storage'
import { fewerLevels, fewestSentences, type Level, levelsFrom, mostSentences, scoringRequest } from '@/model/chat/shades/replyLevels'
import { type ReplyOutline, replyOutline } from '@/model/chat/shades/replyOutline'
import { Observable } from '@/model/observable'
import { type Labs, labs, type ShadeCount } from '@/model/settings/labs'

/** A reply long enough to shade. */
export interface LongReply {
  id: string
  text: string
  outline: ReplyOutline
}

/** `text` as a long reply, given the pieces of Markdown in it; `null` for one that reads quickly as it is, or is too long to ask about. */
export function longReply(text: string, pieces: readonly string[]): LongReply | null {
  // Six sentences don't fit in less.
  if (text.length < 120) return null
  const outline = replyOutline(pieces)
  const count = outline.sentences.length
  return count < fewestSentences || count > mostSentences ? null : { id: replyId(text), text, outline }
}

/** 32-bit FNV-1a and the length, which together tell the replies on one device apart. */
export function replyId(text: string): string {
  let hash = 0x811c9dc5
  for (let index = 0; index < text.length; index++) hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193)
  return `${(hash >>> 0).toString(36)}.${text.length.toString(36)}`
}

const letters: Record<Level, string> = { key: 'k', useful: 'u', plain: 'p', quiet: 'q' }
const levelOf: Record<string, Level> = { k: 'key', u: 'useful', p: 'plain', q: 'quiet' }

const keptKey = 'labs.shades.kept'
/** Of the questions, the weights and how a reply is cut up: levels from another version are asked for again. */
const version = 1
const mostKept = 500
const atOnce = 3
/** What the person had said, cut to what the questions need. */
const longestAsked = 2000
/** How long to wait after a service couldn't answer: longer each time in a row. */
const pauses = [2_000, 10_000, 60_000]
/** After what only the person can put right, such as credit. Settings can try again at once. */
const longPause = 600_000
const passes = new Set(['unreachable', 'offline', 'busy', 'down'])
/** A reply that's never answered isn't asked about for ever. */
const mostTries = 5

interface Wanted {
  reply: LongReply
  asked: () => string
}

type Ask = (service: ScoringService, request: ScoringRequest) => Promise<{ answers: ScoringAnswers }>
/** Levels by a reply's `id`, as they're kept. */
export type KeptLevels = Record<string, string>

export class ReplyShades extends Observable {
  /** Why the last reply couldn't be scored, for Settings. */
  problem: string | null = null
  private kept = new Map<string, string>()
  private read = false
  /** The replies on screen that have no levels yet. */
  private readonly wanted = new Map<string, Wanted>()
  private readonly asking = new Set<string>()
  /** How often each reply couldn't be scored, for its own sake or the service's. */
  private readonly tries = new Map<string, number>()
  /** Pauses in a row. */
  private paused = 0
  /** Goes up with a new key, service or start, so an answer from before it changes nothing. */
  private round = 0
  private timer: ReturnType<typeof setTimeout> | null = null
  private demo: (() => Promise<KeptLevels>) | null = null

  constructor(
    private readonly settings: Labs = labs,
    private readonly ask: Ask = (service, request) => api.score(service, request)
  ) {
    super()
    // Another key, service or answer to "is it on": try again.
    let last = this.settings.shades
    this.settings.subscribe(() => {
      if (last === this.settings.shades) return
      last = this.settings.shades
      this.retry()
    })
  }

  /** The demo: levels made beforehand for its replies, and nothing asked or kept. `null` leaves it. */
  useDemo(levels: (() => Promise<KeptLevels>) | null) {
    if (levels === null && this.demo === null) return
    this.demo = levels
    this.kept.clear()
    this.read = levels !== null
    // What was asked before is no answer now.
    this.retry()
  }

  /** A reply's levels, a letter a sentence, or `null` when there are none yet. */
  levelsOf(reply: LongReply): string | null {
    this.readKept()
    const levels = this.kept.get(reply.id)
    return levels?.length === reply.outline.sentences.length ? levels : null
  }

  /** Asks about `reply` when its turn comes, and again if that fails. Returns the way to say it's off the screen. */
  want(reply: LongReply, asked: () => string): () => void {
    const wanted = { reply, asked }
    this.wanted.set(reply.id, wanted)
    // Once the rows of a chat that's opening have all said so: the newest goes first.
    queueMicrotask(() => this.next())
    return () => {
      if (this.wanted.get(reply.id) === wanted) this.wanted.delete(reply.id)
    }
  }

  /** Starts over: after a new key, one that works again, or another service. */
  retry() {
    this.round++
    this.paused = 0
    this.tries.clear()
    this.resume()
    this.say(null)
    this.next()
  }

  private say(problem: string | null) {
    if (this.problem === problem) return
    this.problem = problem
    this.changed()
  }

  private next() {
    while (this.settings.shades !== null && this.timer === null && this.asking.size < atOnce) {
      const wanted = [...this.wanted.values()].findLast(({ reply }) => !this.asking.has(reply.id) && (this.tries.get(reply.id) ?? 0) < mostTries && this.levelsOf(reply) === null)
      if (!wanted) return
      const { id } = wanted.reply
      this.asking.add(id)
      void this.score(this.settings.shades, wanted).finally(() => {
        this.asking.delete(id)
        this.next()
      })
    }
  }

  private async score(service: ScoringService, { reply, asked }: Wanted) {
    const { round, demo } = this
    try {
      if (demo) {
        const levels = (await demo())[reply.id]
        if (demo !== this.demo) return
        return levels ? this.keep(reply.id, levels) : void this.tries.set(reply.id, mostTries)
      }
      const { answers } = await this.ask(service, scoringRequest(reply.outline, reply.text, asked().slice(0, longestAsked)))
      // Into or out of the demo meanwhile: its levels aren't kept among yours.
      if (demo !== this.demo) return
      const levels = levelsFrom(reply.outline, answers)
      if (!levels) throw new ApiFailure(502, 'down', 'A reply came back only half scored.')
      this.keep(reply.id, levels.map((level) => letters[level]).join(''))
      if (round !== this.round) return
      this.paused = 0
      this.say(null)
    } catch (error) {
      if (round !== this.round) return
      const { code, message } = error instanceof ApiFailure ? error : { code: 'down', message: 'Something went wrong.' }
      // This reply, more likely than the service: the others go on.
      if (code === 'failed' || code === 'bad_request') {
        this.tries.set(reply.id, mostTries)
        return this.say(message)
      }
      if (code === 'down') this.tries.set(reply.id, (this.tries.get(reply.id) ?? 0) + 1)
      if (!passes.has(code)) {
        this.say(message)
        return this.pause(longPause)
      }
      // Our own server gone says what to do itself.
      this.say(code === 'offline' ? message : `${message} Usual Bot will try again soon.`)
      // Another of the same few already started it.
      if (this.timer === null) this.pause(pauses[Math.min(this.paused++, pauses.length - 1)])
    }
  }

  private pause(time: number) {
    this.resume()
    this.timer = setTimeout(() => {
      this.timer = null
      this.next()
    }, time)
  }

  private resume() {
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = null
  }

  private readKept() {
    if (this.read) return
    this.read = true
    this.kept = new Map(Object.entries(savedLevels()))
  }

  private keep(id: string, levels: string) {
    this.kept.set(id, levels)
    this.changed()
    if (this.demo) return
    // Over what another window of the app kept meanwhile.
    const all = { ...savedLevels() }
    delete all[id]
    local.setJSON(keptKey, { version, levels: Object.fromEntries([...Object.entries(all), [id, levels]].slice(-mostKept)) })
  }
}

function savedLevels(): KeptLevels {
  const saved = local.getJSON<{ version?: number; levels?: KeptLevels } | null>(keptKey, null)
  return saved?.version === version && saved.levels ? saved.levels : {}
}

/** Kept levels as the page draws them. All four are kept, so choosing how many to show asks nothing again. */
export const readLevels = (levels: string, count: ShadeCount): Level[] => [...levels].map((letter) => fewerLevels(levelOf[letter] ?? 'plain', count))

export const replyShades = new ReplyShades()
