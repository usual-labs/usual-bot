/** Pictures full size, over everything: which ones, and which to start at. A chat's pictures are the web's own list of them. */
import type { File } from 'expo-file-system'
import { type ChatPicture, type MemberOf, pictureCaption, pictureIndex, picturesIn, pilePictures, spokenPicture } from '@/features/pictures/chatPictures'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import { watch } from '@/model/watch/watch'
import { navigation } from '../navigation'
import { type PictureSource, pictureOf } from './pictureOf'
import { type FileSource, getFile } from './source'

export interface ShownPicture {
  id: string
  name: string
  load: () => Promise<PictureSource>
  /** On this phone, to share or keep. */
  file: () => Promise<File>
  caption: string
  spoken: string
  /** Goes to the message it's in. */
  show: (() => void) | null
}

const galleries = new Map<number, { pictures: ShownPicture[]; start: number; isPile: boolean }>()
let next = 1

export const galleryOf = (id: number) => galleries.get(id)

export function showPictures(pictures: ShownPicture[], start: number, isPile = false) {
  if (!navigation.isReady()) return
  // The one before has gone.
  galleries.clear()
  const id = next++
  galleries.set(id, { pictures, start, isPile })
  watch('pictures.opened', { count: pictures.length })
  navigation.navigate('Pictures', { id })
}

interface Shown {
  source: FileSource
  items: readonly TranscriptItem[]
  name: string
  memberOf?: MemberOf
  profile: string | null
  go: (item: number) => void
}

/** The picture at `path` among `items`' others, or alone when it isn't one of them. */
export function showChatPictures({ path, ...shown }: Shown & { path: string }) {
  const found = picturesIn(shown.items, shown.memberOf)
  const start = pictureIndex(found, path, shown.profile)
  show(start === null ? pilePictures([], [path], shown.profile) : found, start ?? 0, shown)
}

/** Only a pile's pictures, each as the chat has it. */
export function showPile({ paths, ...shown }: Shown & { paths: readonly string[] }) {
  show(pilePictures(picturesIn(shown.items, shown.memberOf), paths, shown.profile), 0, shown, true)
}

function show(pictures: readonly ChatPicture[], start: number, { source, name, go }: Shown, isPile = false) {
  showPictures(
    pictures.map((picture, index) => {
      const own = { ...source, profile: picture.profile ?? source.profile }
      return {
        id: picture.id,
        name: picture.name,
        load: () => pictureOf(own, picture.path),
        file: () => getFile(own, picture.path),
        caption: pictureCaption(picture, index, pictures.length, name),
        spoken: spokenPicture(picture, index, pictures.length, name),
        show: picture.itemId === null ? null : () => go(picture.itemId!)
      }
    }),
    start,
    isPile
  )
}
