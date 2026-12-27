/**
 * Where a message's files come from: the photo library, the camera, a scan, Files, or what was
 * copied. Each stays a file on the phone, read only as it's sent.
 */
import * as Clipboard from 'expo-clipboard'
import * as DocumentPicker from 'expo-document-picker'
import { File, Paths } from 'expo-file-system'
import * as ImagePicker from 'expo-image-picker'
import { uuid } from '@/gateway/json'
import { extensionOf } from '@/features/files/fileKind'
import { stopwatch, watch } from '@/model/watch/watch'
import { native } from '../../modules/phone-parts'
import { attachment, type PhoneAttachment } from './attached'

export type Source = 'photos' | 'camera' | 'scan' | 'files' | 'paste'

/** A file to attach, or a video to make smaller first. */
export interface Found {
  files: PhoneAttachment[]
  videos: Array<{ name: string; load: () => Promise<string> }>
}

type Picked = { files: Array<{ uri: string; name: string }>; videos?: Found['videos'] }

const inWords: Record<Source, (longestVideo: number) => Promise<Picked>> = {
  async photos() {
    if (!native) return { files: [] }
    const chosen = await native.pickMedia(10)
    const photos = chosen.filter(({ isVideo }) => !isVideo)
    const files = await Promise.all(
      photos.map(async ({ id }, index) => {
        const { uri } = await native!.takePicked(id)
        return { uri, name: `Photo ${index + 1}.${endingOf(uri)}` }
      })
    )
    return { files, videos: chosen.filter(({ isVideo }) => isVideo).map(({ id }, index) => ({ name: `Video ${index + 1}`, load: async () => (await native!.takePicked(id)).uri })) }
  },
  async camera(longestVideo) {
    const { granted } = await ImagePicker.requestCameraPermissionsAsync()
    if (!granted) throw new Error('The camera is off for Usual Bot Trial. Turn it on in Settings › Apps › Usual Bot Trial, then try again.')
    const { assets } = await ImagePicker.launchCameraAsync({ mediaTypes: ['images', 'videos'], quality: 0.85, videoMaxDuration: Math.floor(longestVideo) })
    const taken = assets?.[0]
    if (!taken) return { files: [] }
    if (taken.type === 'video') return { files: [], videos: [{ name: 'Video', load: async () => taken.uri }] }
    return { files: [{ uri: taken.uri, name: `Photo.${endingOf(taken.uri)}` }] }
  },
  async scan() {
    return { files: (await native?.scanDocument()) ?? [] }
  },
  async files() {
    const { assets } = await DocumentPicker.getDocumentAsync({ multiple: true, copyToCacheDirectory: true })
    return { files: (assets ?? []).map(({ uri, name }) => ({ uri, name })) }
  },
  async paste() {
    const picture = await Clipboard.getImageAsync({ format: 'png' })
    if (!picture) throw new Error('There’s no picture to paste.')
    const file = new File(Paths.cache, `pasted-${uuid()}.png`)
    file.write(picture.data.replace(/^data:[^,]*,/, ''), { encoding: 'base64' })
    return { files: [{ uri: file.uri, name: 'Image.png' }] }
  }
}

const endingOf = (uri: string) => extensionOf(uri).replace('jpeg', 'jpg')

/** Asks for files. None when you changed your mind; throws with what to do when the phone said no. */
export async function attachFrom(source: Source, longestVideo = 60): Promise<Found> {
  const ms = stopwatch()
  const { files: picked, videos = [] } = await inWords[source](longestVideo)
  const files = picked.map(({ uri, name }) => attachment(uri, name))
  watch('attach.picked', { from: source, files: files.length, videos: videos.length, kb: Math.round(files.reduce((sum, file) => sum + file.data.size, 0) / 1024), kinds: [...new Set(files.map((file) => extensionOf(file.name)))].join(' '), ms: ms() })
  return { files, videos }
}
