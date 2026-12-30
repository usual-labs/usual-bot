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
const pause = 60_000

type Ask = (service: ScoringService, request: ScoringRequest) => Promise<{ answers: ScoringAnswers }>
/** Levels by a reply's `id`, as they're kept. */
export type KeptLevels = Record<string, string>

export class ReplyShades extends Observable {
  /** Why the last reply couldn't be scored, for Settings. */
  problem: string | null = null
  /** The key or its credit is no good, so nothing is asked until the person changes something. */
  private stopped = false
  private kept = new Map<string, string>()
  private read = false
  private readonly waiting = new Map<string, { reply: LongReply; asked: () => string }>()
  private readonly asking = new Set<string>()
  /** Replies the model wouldn't score, not asked about again until the page opens anew. */
  private readonly refused = new Set<string>()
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

  /** The demo: levels made beforehand for its replies, and nothing asked or kept. */
  useDemo(levels: () => Promise<KeptLevels>) {
    this.demo = levels
    this.kept.clear()
    this.read = true
  }

  /** A reply's levels, a letter a sentence, or `null` when there are none yet. */
  levelsOf(reply: LongReply): string | null {
    this.readKept()
    const levels = this.kept.get(reply.id)
    return levels?.length === reply.outline.sentences.length ? levels : null
  }

  /** Asks about `reply` when its turn comes. Returns the way to say it's off the screen. */
  want(reply: LongReply, asked: () => string): () => void {
    if (this.refused.has(reply.id) || this.asking.has(reply.id)) return () => undefined
    this.waiting.set(reply.id, { reply, asked })
    // Once the rows of a chat that's opening have all said so: the newest goes first.
    queueMicrotask(() => this.next())
    return () => this.waiting.delete(reply.id)
  }

  /** After a new key, or another service. */
  retry() {
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = null
    this.stopped = false
    this.say(null)
    this.next()
  }

  private say(problem: string | null) {
    if (this.problem === problem) return
    this.problem = problem
    this.changed()
  }

  private next() {
    while (this.settings.shades !== null && !this.stopped && this.timer === null && this.asking.size < atOnce && this.waiting.size > 0) {
      const [id, { reply, asked }] = [...this.waiting].at(-1)!
      this.waiting.delete(id)
      if (this.levelsOf(reply) !== null || this.asking.has(id)) continue
      this.asking.add(id)
      void this.score(this.settings.shades, reply, asked).finally(() => {
        this.asking.delete(id)
        this.next()
      })
    }
  }

  private async score(service: ScoringService, reply: LongReply, asked: () => string) {
    try {
      if (this.demo) {
        const levels = (await this.demo())[reply.id]
        return levels ? this.keep(reply.id, levels) : void this.refused.add(reply.id)
      }
      const { answers } = await this.ask(service, scoringRequest(reply.outline, reply.text, asked().slice(0, longestAsked)))
      this.say(null)
      const levels = levelsFrom(reply.outline, answers)
      if (levels) this.keep(reply.id, levels.map((level) => letters[level]).join(''))
      else this.refused.add(reply.id)
    } catch (error) {
      // Turned off or switched meanwhile: that failure is nobody's news.
      if (this.settings.shades !== service) return
      const failure = error instanceof ApiFailure ? error : null
      this.say(failure?.message ?? 'Something went wrong. Usual Bot will try again soon.')
      // This reply, more likely than the service.
      if (failure?.code === 'failed' || failure?.code === 'bad_request') return void this.refused.add(reply.id)
      this.waiting.set(reply.id, { reply, asked })
      if (failure?.status === 401 || failure?.status === 402 || failure?.status === 423) this.stopped = true
      else this.timer ??= setTimeout(() => this.retry(), pause)
    }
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
