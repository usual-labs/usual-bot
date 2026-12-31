/**
 * One artifact on screen, as both apps show it: its page, which runs in a frame of its own
 * (`shared/artifactFrame.ts`), and what the page asks of its data, hears and says. The apps draw the frame and
 * hand on its messages; everything else about a running page is decided here.
 */
import { type ArtifactFrameMessage, type ArtifactPageMessage, type ArtifactStatement, artifactVersion } from '@shared/artifactFrame'
import { describeError } from '@/gateway/errors'
import { type Artifact, nameFromId, type PageFailure } from '@/model/artifacts/artifact'
import { type BotArtifacts, goneFailure, refusal } from '@/model/artifacts/BotArtifacts'
import { type ArtifactCopy, LastAnswers } from '@/model/artifacts/copies'
import { pagePrompt } from '@/model/artifacts/pagePrompt'
import { isRefused } from '@/model/artifacts/source'
import { artifactWords } from '@/model/artifacts/words'
import { PageLink, type PageLinkHost } from '@/model/chat/pageLink'
import { Observable } from '@/model/observable'

export type ArtifactPagePhase =
  | { kind: 'loading' }
  /** The Bot is writing it: there's no page yet. */
  | { kind: 'making' }
  | { kind: 'running'; html: string; revision: number }
  | { kind: 'gone' }
  /** Offline, with no copy of it here. */
  | { kind: 'offline' }
  /** The gateway's plugin is from before artifacts. */
  | { kind: 'unsupported' }
  /** Its page needs an app newer than this one. */
  | { kind: 'newer'; revision: number }
  | { kind: 'failed'; reason: string }

type Say = (message: ArtifactPageMessage) => void

interface Ask {
  id: number
  statements: ArtifactStatement[]
  write: boolean
  say: Say
}

/** Reads a page has going at once. The rest wait, so a page that asks a lot doesn't hold up the app's own requests. */
const mostReads = 3
const copyDelayMs = 2_000

export class ArtifactPage extends Observable {
  phase: ArtifactPagePhase = { kind: 'loading' }
  failure: PageFailure | null = null
  /** The page has drawn, so one it replaces can go. */
  hasLoaded = false
  /** Showing this device's copy, or what the page last read before the link went: from when (ms). */
  keptFrom: number | null = null
  /** The artifact as the copy has it, until the list does. */
  private copied: Artifact | null = null
  private answers = new LastAnswers()
  /** When what it shows was read (ms). */
  private answeredAt: number | null = null
  private say: Say | null = null
  private readonly link: PageLink
  /** What the data was at when the page last read or changed it. */
  private at: string | null = null
  private waiting: Ask[] = []
  private running = 0
  private isWriting = false
  private starts = 0
  private loads = 0
  private loadingRevision: number | null | undefined
  private wasOnline: boolean
  private copyTimer: ReturnType<typeof setTimeout> | null = null

  constructor(
    readonly bot: BotArtifacts,
    readonly id: string,
    host: PageLinkHost
  ) {
    super()
    const { send } = host
    // What the page sends goes with whose words they are, for the Bot and the chat.
    this.link = new PageLink({ ...host, send: send && ((words) => send(pagePrompt({ id, name: this.artifact?.name ?? nameFromId(id) }, words))) })
    this.wasOnline = bot.isOnline
  }

  /** While it's in a tab, in view or behind. Answers the way to stop. */
  start(): () => void {
    const stops = [this.bot.follow(), this.bot.subscribe(() => this.moved())]
    void this.load()
    return () => {
      for (const stop of stops) stop()
      this.loads += 1
      this.loadingRevision = undefined
      this.say = null
      this.saveCopy()
    }
  }

  get artifact(): Artifact | null {
    return this.bot.get(this.id) ?? this.copied
  }

  /** The sites it may load from. */
  get sites(): string[] {
    return (this.artifact?.sites ?? []).filter(({ state }) => state === 'allowed').map(({ host }) => host)
  }

  /** The site it's waiting for you to answer about, one at a time. */
  get siteAsked() {
    return this.artifact?.sites.find(({ state }) => state === 'asked') ?? null
  }

  /** Another key is another frame: a page written again, another site allowed, or Try Again. */
  get frameKey(): string {
    return [this.phase.kind === 'running' ? this.phase.revision : '', this.starts, ...this.sites].join('|')
  }

  /** It stopped working and shows nothing, so the tab says so in its place. Offline, it only couldn't load all of itself. */
  get isBroken(): boolean {
    return this.phase.kind === 'running' && this.failure?.isBlank === true
  }

  // MARK: - Its page

  /** Try Again: the page from the start. */
  retry() {
    this.starts += 1
    this.failure = null
    this.hasLoaded = false
    this.bot.setBroken(this.id, null)
    if (this.phase.kind !== 'running') this.phase = { kind: 'loading' }
    void this.load()
    this.changed()
  }

  /** What's known of the artifact, or the link, moved. */
  private moved() {
    const { bot, phase } = this
    const revision = bot.get(this.id)?.pageRevision
    const cameBack = bot.isOnline && !this.wasOnline
    this.wasOnline = bot.isOnline
    if (cameBack) void this.load()
    else if (!bot.isOnline) {
      if (phase.kind === 'loading') void this.load()
      else if (phase.kind === 'running') this.keptFrom ??= this.answeredAt ?? Date.now()
    } else if ((phase.kind === 'running' || phase.kind === 'newer') && revision !== undefined && revision !== phase.revision) void this.load()
    else if (revision !== undefined && (phase.kind === 'making' || phase.kind === 'gone')) void this.load()
    else if (revision === undefined && phase.kind !== 'gone' && phase.kind !== 'loading' && bot.deleted.has(this.id)) this.phase = { kind: 'gone' }
    else if (phase.kind === 'gone' && bot.isBeingMade(this.id)) this.phase = { kind: 'making' }
    else if (phase.kind === 'making' && !bot.isBeingMade(this.id) && revision === undefined) void this.load()
    this.hear()
    this.changed()
  }

  private async load() {
    const { bot, id } = this
    const known = bot.get(id)?.pageRevision ?? null
    // Asked for already, and still on its way.
    if (this.loadingRevision === known && bot.isOnline) return
    const turn = ++this.loads
    const isOver = () => turn !== this.loads
    this.loadingRevision = bot.isOnline ? known : undefined
    try {
      const copy = this.phase.kind === 'running' ? null : await this.copy()
      if (isOver()) return
      if (!bot.isOnline) return copy ? this.run(copy.artifact, copy.page, copy.at) : this.become(this.phase.kind === 'running' ? this.phase : { kind: 'offline' })
      // The page the list names is here already: it's up at once, and asks for its data as ever.
      if (copy && copy.artifact.pageRevision === known) this.run(copy.artifact, copy.page)
      const { artifact, page } = await bot.page(id)
      if (!isOver()) this.run(artifact, page)
    } catch (error) {
      if (!isOver()) this.failed(error)
    } finally {
      if (!isOver()) this.loadingRevision = undefined
    }
  }

  private failed(error: unknown) {
    const { bot, id } = this
    if (goneFailure(error)) {
      // A plugin from before artifacts answers the same, but then the list isn't there either.
      if (bot.phase === 'unsupported') this.become({ kind: 'unsupported' })
      else this.become({ kind: bot.isBeingMade(id) ? 'making' : 'gone' })
    } else if (this.phase.kind !== 'running') this.become({ kind: 'failed', reason: describeError(error) })
    // One that's running goes on; the next change, or the link coming back, loads it again.
  }

  private run({ pageRevision: revision, needs }: Artifact, html: string, keptFrom: number | null = null) {
    const { phase } = this
    if (needs > artifactVersion) return this.become({ kind: 'newer', revision })
    this.keptFrom = keptFrom
    if (phase.kind === 'running' && phase.revision === revision && phase.html === html) {
      // Back from being offline, with the page as it was: what it shows may not be.
      if (keptFrom === null && this.at !== null) this.say?.({ type: 'changed' })
      this.changed()
      return
    }
    this.failure = null
    this.hasLoaded = false
    this.become({ kind: 'running', html, revision })
  }

  private become(phase: ArtifactPagePhase) {
    this.phase = phase
    this.changed()
  }

  // MARK: - What it says

  /** The frame has the page and its port; `say` reaches it. */
  begin(say: Say) {
    this.say = say
    this.at = null
    this.waiting = []
    this.link.reset()
    if (!this.failure && !this.hasLoaded) return
    this.failure = null
    this.hasLoaded = false
    this.changed()
  }

  receive(message: ArtifactFrameMessage) {
    const say = this.say
    if (!say) return
    switch (message?.type) {
      case 'ask':
        this.waiting.push({ id: Number(message.id), statements: Array.isArray(message.statements) ? message.statements : [], write: message.write === true, say })
        this.askNext()
        return
      case 'loaded':
        this.hasLoaded = true
        if (!this.failure && this.phase.kind === 'running') this.bot.setBroken(this.id, null)
        // One that has asked for nothing shows what it did as it loaded.
        if (this.bot.isOnline && this.at === null && this.running === 0) this.answeredAt = Date.now()
        this.saveCopySoon()
        this.changed()
        return
      case 'failed':
        // Offline, a library it loads isn't there: that isn't the page's fault.
        if (this.failure || this.keptFrom !== null || !this.bot.isOnline || this.phase.kind !== 'running') return
        this.failure = { message: String(message.message), line: Number(message.line) || 0, isBlank: message.isBlank === true }
        this.hasLoaded = true
        if (this.failure.isBlank) this.bot.setBroken(this.id, { revision: this.phase.revision, failure: this.failure })
        this.changed()
        return
      case 'drawn':
        if (!this.failure?.isBlank) return
        this.failure = { ...this.failure, isBlank: false }
        this.bot.setBroken(this.id, null)
        this.changed()
        return
      default:
        this.link.receive(message, (id, ack) => say({ type: 'ack', id, ack }))
    }
  }

  // MARK: - Its data

  /** In the order it asked: a change waits for all before it, and nothing overtakes a change. */
  private askNext() {
    const ask = this.waiting[0]
    if (!ask || this.isWriting || this.running >= (ask.write ? 1 : mostReads)) return
    this.waiting.shift()
    this.running += 1
    this.isWriting = ask.write
    void this.answer(ask).finally(() => {
      this.running -= 1
      if (ask.write) this.isWriting = false
      this.askNext()
      this.hear()
    })
    this.askNext()
  }

  private async answer({ id, statements, write, say }: Ask) {
    const isCurrent = () => say === this.say
    try {
      if (!this.bot.isOnline) return this.answerKept({ id, statements, write, say })
      const { answers, was, now } = await this.bot.ask(this.id, statements, write)
      this.answeredAt = Date.now()
      if (!write) this.answers.keep(statements, answers)
      say({ type: 'answer', id, answers })
      if (isCurrent()) this.reached(write ? was : now, now)
      this.saveCopySoon()
    } catch (error) {
      if (goneFailure(error)) void this.bot.refresh()
      const isRefusal = isRefused(error)
      // The page's own mistake.
      if (isRefusal && (error.status === 400 || error.status === 404)) return say({ type: 'answer', id, error: refusal(error) })
      this.answerKept({ id, statements, write, say }, isRefusal ? refusal(error) : artifactWords.noAnswer)
      // It may show the change already, saved or not.
      if (write && isCurrent()) say({ type: 'changed' })
    }
  }

  /** Offline: what it last read here, and no changes. */
  private answerKept({ id, statements, write, say }: Ask, why: string = artifactWords.cantChange) {
    const answers = write ? null : this.answers.to(statements)
    if (answers) say({ type: 'answer', id, answers })
    else say({ type: 'answer', id, error: write ? why : artifactWords.notKept, isOffline: true })
  }

  /** The page now has the data as it was at `before`, and its own change since. It hears of anyone else's it missed. */
  private reached(before: string, now: string) {
    const missed = this.at !== null && this.at !== before
    this.at = now
    if (missed) this.say?.({ type: 'changed' })
  }

  /** The gateway says where the data is. While a change of the page's own is on its way, that may be it. */
  private hear() {
    const now = this.bot.dataAt(this.id)
    if (this.at === null || now === null || this.running > 0 || this.phase.kind !== 'running') return
    this.reached(now, now)
  }

  // MARK: - The offline copy

  private async copy(): Promise<ArtifactCopy | null> {
    const copy = (await this.bot.copies?.load(this.bot.copyKey(this.id))) ?? null
    if (!copy) return null
    this.copied = copy.artifact
    this.answers = new LastAnswers(copy.answers)
    this.answeredAt ??= copy.at
    return copy
  }

  private saveCopySoon() {
    this.copyTimer ??= setTimeout(() => this.saveCopy(), copyDelayMs)
  }

  private saveCopy() {
    if (this.copyTimer) clearTimeout(this.copyTimer)
    this.copyTimer = null
    const { phase, bot } = this
    const artifact = bot.get(this.id)
    if (phase.kind !== 'running' || !artifact || this.answeredAt === null || this.keptFrom !== null) return
    void bot.copies?.save(bot.copyKey(this.id), { version: 1, artifact: { ...artifact, pageRevision: phase.revision }, page: phase.html, answers: this.answers.all, at: this.answeredAt })
  }
}
