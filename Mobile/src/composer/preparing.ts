/**
 * Videos from Photos or the camera being made small enough to send. Each shows in the message box at
 * once and joins its files when it's ready. They're made one at a time: the encoder does one as fast
 * as several, so the first is ready sooner. It goes on while you're in another chat.
 */
import { File } from 'expo-file-system'
import { AppState } from 'react-native'
import { uuid } from '@/gateway/json'
import { Observable } from '@/model/observable'
import { stopwatch, watch } from '@/model/watch/watch'
import { type MadeFile, native } from '../../modules/phone-parts'
import { attached, attachment, type PhoneAttachment } from './attached'
import { longestSeconds, stepFor, tooLong } from './videoPlan'

export interface Preparing {
  id: string
  name: string
  /** `loading`: still coming from Photos. `waiting`: behind another. */
  phase: 'loading' | 'waiting' | 'preparing'
  /** How much is done, from 0 to 1. */
  share: number
  seconds: number | null
  /** Its first moments, a file. */
  picture: string | null
  /** Which one in the photo library it is. */
  asset?: string
}

/** Where a video goes once it's ready, and how much room there is. */
export interface VideoRoom {
  chat: string
  /** The most one file may take there. */
  fileLimit: number
  /** What a message's files may come to in all, where there's a limit. */
  messageLimit?: number
  /** Why it can't join what's attached, if it can't. */
  problem?: (files: PhoneAttachment[]) => string | null
}

interface Work {
  item: Preparing
  room: VideoRoom
  /** The original, once it's here: deleted when the video is ready or given up on. */
  source: string | null
}

const noRoomLeft = 'There’s no room left in this message for a video. Send what’s attached first.'
/** What iOS says when the clip itself can't be read, so another try won't help. */
const cantConvert = 'That video can’t be sent. Usual Bot can’t convert it.'
const codeOf = (error: unknown) => (error as { code?: string } | null)?.code ?? ''
const none: readonly Preparing[] = []

export class PreparingVideos extends Observable {
  private works: Work[] = []
  private running: string | null = null
  private readonly byChat = new Map<string, Preparing[]>()
  private readonly problems = new Map<string, string>()
  /** What a finished video's tile shows, by its file's ID. */
  readonly ready = new Map<string, { picture: string | null; seconds: number | null }>()

  constructor() {
    super()
    native?.addListener?.('onVideo', ({ id, share }) => this.update(id, { share }))
  }

  of(chat: string): readonly Preparing[] {
    return this.byChat.get(chat) ?? none
  }

  /** Why the last one couldn't be added. */
  problem(chat: string): string | null {
    return this.problems.get(chat) ?? null
  }

  dismissProblem(chat: string) {
    if (this.problems.delete(chat)) this.changed()
  }

  /** `load` hands over the original as a file, which is this one's to delete. */
  add(name: string, room: VideoRoom, load: () => Promise<string>, asset?: string) {
    this.problems.delete(room.chat)
    const work: Work = { item: { id: uuid(), name, phase: 'loading', share: 0, seconds: null, picture: null, asset }, room, source: null }
    if (!hasRoom(budgetIn(room))) return this.refuse(work, noRoomLeft)
    this.works = [...this.works, work]
    this.tell()
    const { id } = work.item
    void (async () => {
      const ms = stopwatch()
      let source: string
      try {
        source = await load()
      } catch {
        return this.refuse(work, 'Couldn’t get the video from Photos. Try adding it again.')
      }
      const look = await native?.videoOf(source).catch(() => null)
      // Taken off meanwhile.
      if (!this.has(id)) return erase(source, look?.picture)
      work.source = source
      watch('video.picked', { seconds: Math.round(look?.seconds ?? 0), kb: Math.round((new File(source).size ?? 0) / 1024), ms: ms() })
      if (!look) return this.refuse(work, cantConvert)
      this.update(id, { phase: 'waiting', seconds: look.seconds, picture: look.picture ?? null })
      void this.next()
    })()
  }

  /** Stops one and deletes its files. */
  remove(id: string) {
    const work = this.works.find(({ item }) => item.id === id)
    if (!work) return
    this.drop(work)
    if (this.running === id) void native?.stopVideo(id)
    else erase(work.source, work.item.picture)
  }

  private async next(): Promise<void> {
    if (this.running) return
    const work = this.works.find(({ item }) => item.phase === 'waiting')
    if (!work) return
    const { id } = work.item
    const budget = budgetIn(work.room)
    if (!hasRoom(budget)) {
      this.refuse(work, noRoomLeft)
      return this.next()
    }
    this.running = id
    this.update(id, { phase: 'preparing', share: 0 })
    const ms = stopwatch()
    let isReady = false
    try {
      const made = await this.make(work, budget)
      if (this.has(id)) isReady = this.finish(work, made)
      else erase(made.uri)
      watch('video.ready', { kb: Math.round(made.bytes / 1024), ms: ms() })
    } catch (error) {
      watch('problem.video', { code: error instanceof TooLong ? 'too_long' : codeOf(error), words: error instanceof Error ? error.message : '' })
      if (this.has(id)) this.refuse(work, words(error, budget < work.room.fileLimit))
    }
    this.running = null
    erase(work.source, isReady ? null : work.item.picture)
    return this.next()
  }

  /** The encoder isn't the app's while it's off the screen, so what stopped there starts again once it's back, twice at most. */
  private async make(work: Work, budget: number): Promise<MadeFile> {
    for (let again = 0; ; again++) {
      try {
        return await this.fitted(work, budget)
      } catch (error) {
        const isAway = AppState.currentState !== 'active'
        if (again >= 2 || error instanceof TooLong || ['stopped', 'cant_convert'].includes(codeOf(error)) || !(isAway || codeOf(error) === 'interrupted')) throw error
        if (isAway) await onScreen()
        if (!this.has(work.item.id)) throw error
      }
    }
  }

  private async fitted({ item, source }: Work, budget: number): Promise<MadeFile> {
    for (let step = stepFor(item.seconds ?? 0, budget); step; step = stepFor(item.seconds ?? 0, budget, step)) {
      const made = await native!.exportVideo(item.id, source!, step)
      if (made.bytes <= budget) return made
      // The encoder went over its rate: one smaller step, if there is one.
      erase(made.uri)
    }
    throw new TooLong(budget)
  }

  private finish(work: Work, made: MadeFile): boolean {
    const file = { ...attachment(made.uri, `${work.item.name}.mp4`), asset: work.item.asset }
    const problem = work.room.problem?.([...attached.of(work.room.chat), file])
    if (problem) {
      erase(made.uri)
      this.refuse(work, problem)
      return false
    }
    this.ready.set(file.id, { picture: work.item.picture, seconds: work.item.seconds })
    this.drop(work)
    attached.add(work.room.chat, [file])
    return true
  }

  private refuse(work: Work, problem: string) {
    this.problems.set(work.room.chat, problem)
    if (this.running !== work.item.id) erase(work.source, work.item.picture)
    this.drop(work)
  }

  private has(id: string) {
    return this.works.some(({ item }) => item.id === id)
  }

  private update(id: string, change: Partial<Preparing>) {
    const work = this.works.find(({ item }) => item.id === id)
    if (!work) return
    work.item = { ...work.item, ...change }
    this.tell()
  }

  private drop(work: Work) {
    this.works = this.works.filter((other) => other !== work)
    this.tell()
  }

  private tell() {
    this.byChat.clear()
    for (const { item, room } of this.works) this.byChat.set(room.chat, [...(this.byChat.get(room.chat) ?? []), item])
    this.changed()
  }
}

class TooLong extends Error {
  constructor(readonly budget: number) {
    super('too long')
  }
}

function words(error: unknown, withOthers: boolean): string {
  if (error instanceof TooLong) return tooLong(error.budget, withOthers)
  if (codeOf(error) === 'cant_convert') return cantConvert
  if (codeOf(error) === 'interrupted') return 'The video stopped preparing while Usual Bot was in the background. Add it again.'
  return 'Couldn’t prepare the video. Try adding it again.'
}

/** What a video may take there now. */
function budgetIn({ chat, fileLimit, messageLimit }: VideoRoom): number {
  return messageLimit === undefined ? fileLimit : Math.min(fileLimit, messageLimit - attached.of(chat).reduce((sum, file) => sum + file.data.size, 0))
}

/** At least a short clip's. */
const hasRoom = (budget: number) => longestSeconds(budget) >= 10

function erase(...files: Array<string | null | undefined>) {
  for (const uri of files) {
    if (!uri) continue
    try {
      new File(uri).delete()
    } catch {
      // Gone already, or iOS's to clear.
    }
  }
}

const onScreen = () =>
  new Promise<void>((resolve) => {
    const listener = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return
      listener.remove()
      resolve()
    })
  })

export const videos = new PreparingVideos()
