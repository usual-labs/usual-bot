import type { DesktopHearProblem, DesktopSaid, DesktopSpeechLists, DesktopSpeechPermission, DesktopWords } from '../../../Web/shared/desktopSpeech.js'
import { stopwatch, watch } from '../../../Web/src/model/watch/watch.js'
import type { PageIPC } from '../fromPage.js'
import type { Helper } from './helper.js'
import type { HelperReply } from './helperLines.js'

/** Someone may read macOS's question first. */
const askMs = 5 * 60_000

/** The parts of a page (`Electron.WebContents`) this needs; a fake in tests. */
type Page = Pick<Electron.WebContents, 'id' | 'send' | 'isDestroyed' | 'once' | 'removeListener'>

export interface Microphone {
  status(): 'undecided' | 'allowed' | 'denied'
  ask(): Promise<boolean>
}

interface Hearing {
  page: Page
  /** The page's own number for it. */
  token: number
  since: () => number
}

const panes = { speech: 'Privacy_SpeechRecognition', microphone: 'Privacy_Microphone' } as const

const numberOf = (value: unknown): number | null => (typeof value === 'number' && Number.isSafeInteger(value) ? value : null)
const wordsOf = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null)

/**
 * Dictation and calls "On this Mac": the page's sound on its way to Apple's speech recognition in
 * the helper, and the words and a voice on their way back to the page that asked. Two pages can
 * listen at once and number theirs the same, so the helper gets numbers of this one's. A page that
 * goes takes what it was hearing and saying with it.
 */
export class SpeechDesk {
  private count = 0
  private readonly hearings = new Map<number, Hearing>()
  /** The sentence each page is hearing said. */
  private readonly sayings = new Map<number, { page: Page; token: number; mine: number }>()
  private readonly followed = new Map<number, () => void>()

  constructor(
    ipc: Pick<PageIPC, 'on' | 'handle' | 'answerNow'>,
    private readonly helper: Pick<Helper, 'ask' | 'tell' | 'isRunning'>,
    /** The microphone's permission, which the app has and the helper never uses. */
    private readonly microphone: Microphone,
    isOffered: boolean,
    openPane: (pane: string) => void
  ) {
    ipc.answerNow('desktop:speech-now', false, () => isOffered)
    ipc.handle<DesktopSpeechLists | null>('desktop:speech-lists', null, () => this.lists())
    ipc.handle<DesktopSpeechPermission>('desktop:speech-permission', 'speechOff', () => this.permission())
    ipc.handle<DesktopSpeechPermission>('desktop:speech-ask', 'speechOff', () => this.ask())
    ipc.handle<DesktopHearProblem>('desktop:hear', 'unavailable', (raw, page) => this.hear(raw, page))
    ipc.on('desktop:sound', (raw, page) => {
      const { token, pcm } = (raw ?? {}) as { token?: unknown; pcm?: unknown }
      const mine = this.find(page, token)
      if (mine !== null && pcm instanceof Uint8Array) this.helper.tell('sound', { token: mine, pcm: Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength).toString('base64') })
    })
    ipc.on('desktop:hear-finish', (token, page) => {
      const mine = this.find(page, token)
      if (mine !== null) this.helper.tell('finishHearing', { token: mine })
    })
    ipc.on('desktop:hear-stop', (token, page) => {
      const mine = this.find(page, token)
      if (mine !== null) this.drop(mine)
    })
    ipc.on('desktop:say', (raw, page) => this.say(raw, page))
    ipc.on('desktop:hush', (_, page) => this.hush(page.id))
    ipc.on('desktop:speech-settings', (pane) => {
      if (pane === 'speech' || pane === 'microphone') openPane(panes[pane])
    })
  }

  private async lists(): Promise<DesktopSpeechLists | null> {
    const reply = await this.helper.ask('speechLists')
    if (!reply?.languages || !reply.voices) return null
    return { language: reply.language ?? 'en-US', languages: reply.languages, voices: reply.voices }
  }

  private async permission(): Promise<DesktopSpeechPermission> {
    const speech = (await this.helper.ask('speechStatus'))?.speech
    const microphone = this.microphone.status()
    // Nothing said yet, as the helper is still starting: asked before it's needed, that's no harm.
    if (speech === undefined || speech === 'undecided' || (speech === 'allowed' && microphone === 'undecided')) return 'undecided'
    return speech !== 'allowed' ? 'speechOff' : microphone === 'allowed' ? 'allowed' : 'microphoneOff'
  }

  private async ask(): Promise<DesktopSpeechPermission> {
    const ms = stopwatch()
    const reply = await this.helper.ask('askSpeech', {}, askMs)
    // With no helper there's nobody to ask, and `hear` says it can't.
    const answer = reply && reply.speech !== 'allowed' ? 'speechOff' : (await this.microphone.ask()) ? 'allowed' : 'microphoneOff'
    watch('speech.permission', { answer, ms: ms() })
    return answer
  }

  // MARK: Hearing

  private find(page: Page, token: unknown): number | null {
    for (const [mine, hearing] of this.hearings) if (hearing.page.id === page.id && hearing.token === token) return mine
    return null
  }

  private async hear(raw: unknown, page: Page): Promise<DesktopHearProblem> {
    const { token: given, language, onDevice } = (raw ?? {}) as { token?: unknown; language?: unknown; onDevice?: unknown }
    const token = numberOf(given)
    if (token === null || !this.helper.isRunning) return 'unavailable'
    const before = this.find(page, token)
    if (before !== null) this.drop(before)
    const mine = ++this.count
    this.follow(page)
    this.hearings.set(mine, { page, token, since: stopwatch() })
    // Asked before anything is waited for: the sound that follows finds it started.
    const reply = await this.helper.ask('hear', { token: mine, language: wordsOf(language) ?? undefined, onDevice: onDevice !== false })
    watch('speech.hears', { ok: reply?.ok ?? false, why: reply?.why, where: reply?.step })
    if (reply?.ok) return null
    this.drop(mine)
    return reply?.why === 'permission' ? 'permission' : 'unavailable'
  }

  private drop(mine: number) {
    if (this.hearings.delete(mine)) this.helper.tell('stopHearing', { token: mine })
  }

  // MARK: Speaking

  private say(raw: unknown, page: Page) {
    const { token: given, text, language, voice, speed } = (raw ?? {}) as Record<string, unknown>
    const token = numberOf(given)
    if (token === null) return
    if (typeof text !== 'string' || !this.helper.isRunning) return page.send('desktop:said', { token, ended: true } satisfies DesktopSaid)
    const mine = ++this.count
    this.follow(page)
    this.sayings.set(page.id, { page, token, mine })
    this.helper.tell('say', {
      token: mine,
      speaker: page.id,
      text,
      language: wordsOf(language) ?? undefined,
      voice: wordsOf(voice) ?? undefined,
      speed: typeof speed === 'number' && Number.isFinite(speed) ? speed : 1
    })
  }

  private hush(id: number) {
    if (this.sayings.delete(id)) this.helper.tell('hush', { speaker: id })
  }

  // MARK: What comes back

  /** A line of the helper's own: words, or a voice. */
  heard(reply: HelperReply) {
    if (reply.token === undefined) return
    if (reply.event === 'words') {
      const hearing = this.hearings.get(reply.token)
      if (!hearing) return
      const words: DesktopWords = { token: hearing.token }
      if (reply.words !== undefined) words.words = reply.words
      if (reply.endsUtterance) words.endsUtterance = true
      if (reply.domain !== undefined) words.error = { domain: reply.domain, code: reply.code ?? 0, reason: reply.reason ?? '' }
      if (reply.ended) {
        words.ended = true
        this.hearings.delete(reply.token)
        watch('speech.heard', { ms: hearing.since(), domain: reply.domain, code: reply.code })
      }
      return tell(hearing.page, 'desktop:words', words)
    }
    const saying = [...this.sayings.values()].find(({ mine }) => mine === reply.token)
    if (!saying) return
    const said: DesktopSaid = { token: saying.token }
    if (reply.pcm !== undefined) {
      said.pcm = Uint8Array.from(Buffer.from(reply.pcm, 'base64'))
      said.rate = reply.rate
    }
    if (reply.ended) {
      said.ended = true
      this.sayings.delete(saying.page.id)
    }
    tell(saying.page, 'desktop:said', said)
  }

  /** The helper went, with everything it was hearing and saying: each page is told, rather than left waiting. */
  helperStopped() {
    const hearings = [...this.hearings.values()]
    const sayings = [...this.sayings.values()]
    this.hearings.clear()
    this.sayings.clear()
    for (const { page, token } of hearings) {
      tell(page, 'desktop:words', { token, ended: true, error: { domain: 'UsualBot', code: 1, reason: 'speech recognition stopped' } } satisfies DesktopWords)
    }
    for (const { page, token } of sayings) tell(page, 'desktop:said', { token, ended: true } satisfies DesktopSaid)
  }

  /** Until the page closes, crashes or loads again: what it was doing then ends. */
  private follow(page: Page) {
    if (this.followed.has(page.id)) return
    const { id } = page
    const gone = () => {
      this.followed.get(id)?.()
      this.followed.delete(id)
      for (const [mine, hearing] of [...this.hearings]) if (hearing.page.id === id) this.drop(mine)
      this.sayings.delete(id)
      this.helper.tell('hush', { speaker: id })
    }
    const events = ['destroyed', 'render-process-gone', 'did-navigate'] as const
    for (const event of events) page.once(event as 'destroyed', gone)
    this.followed.set(id, () => {
      if (!page.isDestroyed()) for (const event of events) page.removeListener(event as 'destroyed', gone)
    })
  }
}

function tell(page: Page, channel: string, value: unknown) {
  if (!page.isDestroyed()) page.send(channel, value)
}
