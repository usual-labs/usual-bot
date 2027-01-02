/**
 * What's ticked in the photo library for each chat (`AttachSheet`). A tick is a tile in the message box, so
 * there's nothing to keep in step: a photo taken off the box has lost its tick when the library opens again.
 */
import { extensionOf } from '@/features/files/fileKind'
import { Observable } from '@/model/observable'
import { safeWords, watch } from '@/model/watch/watch'
import { native, type PickedPhoto } from '../../modules/phone-parts'
import { sayProblem } from '../kit/dialogs'
import { attached, attachment } from './attached'
import { type VideoRoom, videos } from './preparing'

/** The most to tick at once. */
export const mostPhotos = 10

class PhotoPicks extends Observable {
  /** Photos still coming from the library, by chat. */
  private readonly coming = new Map<string, Set<string>>()
  /** One after another, so they join the box in the order you ticked them. */
  private last: Promise<void> = Promise.resolve()

  isLoading(chat: string): boolean {
    return (this.coming.get(chat)?.size ?? 0) > 0
  }

  of(chat: string): string[] {
    return [...[...attached.of(chat), ...videos.of(chat)].flatMap(({ asset }) => asset ?? []), ...(this.coming.get(chat) ?? [])]
  }

  /** `photos` is everything that's ticked now. */
  choose(room: VideoRoom, photos: PickedPhoto[]) {
    const { chat } = room
    const ticked = new Set(photos.map(({ id }) => id))
    const before = new Set(this.of(chat))
    const isOff = ({ asset }: { asset?: string }) => asset !== undefined && !ticked.has(asset)
    const off = attached.of(chat).filter(isOff)
    if (off.length > 0) attached.remove(chat, new Set(off.map(({ id }) => id)))
    for (const video of videos.of(chat).filter(isOff)) videos.remove(video.id)
    const coming = this.coming.get(chat) ?? new Set<string>()
    this.coming.set(chat, coming)
    for (const id of coming) if (!ticked.has(id)) coming.delete(id)
    photos.forEach(({ id, isVideo }, index) => {
      if (before.has(id) || !native) return
      watch('photo.ticked', { video: isVideo })
      if (isVideo) return videos.add(`Video ${index + 1}`, room, async () => (await native!.takePicked(id)).uri, id)
      coming.add(id)
      this.last = this.last.then(() => this.take(chat, id, index + 1))
    })
    this.changed()
  }

  private async take(chat: string, id: string, number: number) {
    const coming = this.coming.get(chat)!
    // Unticked meanwhile.
    if (!coming.has(id)) return
    try {
      const { uri } = await native!.takePicked(id)
      if (coming.has(id)) attached.add(chat, [{ ...attachment(uri, `Photo ${number}.${extensionOf(uri).replace('jpeg', 'jpg')}`), asset: id }])
    } catch (error) {
      watch('problem.photo', { words: safeWords(error) })
      if (coming.has(id)) sayProblem('Couldn’t add it', 'Couldn’t get the photo from Photos. Try again.')
    }
    coming.delete(id)
    this.changed()
  }
}

export const photoPicks = new PhotoPicks()
