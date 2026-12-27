/**
 * Where a message's files come from: the photo library, the camera, Files, or what was copied. Each
 * stays a file on the phone, read only as it's sent.
 */
import * as Clipboard from 'expo-clipboard'
import * as DocumentPicker from 'expo-document-picker'
import { File, Paths } from 'expo-file-system'
import * as ImagePicker from 'expo-image-picker'
import { uuid } from '@/gateway/json'
import { extensionOf } from '@/features/files/fileKind'
import { stopwatch, watch } from '@/model/watch/watch'
import type { PhoneAttachment } from './attached'

export type Source = 'photos' | 'camera' | 'files' | 'paste'

const inWords: Record<Source, () => Promise<Array<{ uri: string; name: string }>>> = {
  photos: () => picked(ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images', 'videos', 'livePhotos'], allowsMultipleSelection: true, selectionLimit: 10, quality: 0.85, preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible })),
  async camera() {
    const { granted } = await ImagePicker.requestCameraPermissionsAsync()
    if (!granted) throw new Error('The camera is off for Usual Bot Trial. Turn it on in Settings › Apps › Usual Bot Trial, then try again.')
    return picked(ImagePicker.launchCameraAsync({ mediaTypes: ['images', 'videos'], quality: 0.85, videoMaxDuration: 60 }))
  },
  async files() {
    const { assets } = await DocumentPicker.getDocumentAsync({ multiple: true, copyToCacheDirectory: true })
    return (assets ?? []).map(({ uri, name }) => ({ uri, name }))
  },
  async paste() {
    const picture = await Clipboard.getImageAsync({ format: 'png' })
    if (!picture) throw new Error('There’s no picture to paste.')
    const file = new File(Paths.cache, `pasted-${uuid()}.png`)
    file.write(picture.data.replace(/^data:[^,]*,/, ''), { encoding: 'base64' })
    return [{ uri: file.uri, name: 'Image.png' }]
  }
}

async function picked(asking: Promise<ImagePicker.ImagePickerResult>) {
  const { assets } = await asking
  return (assets ?? []).map(({ uri, fileName, type }, index) => ({ uri, name: nameFor(uri, fileName, `${type === 'video' ? 'Video' : 'Photo'}${index === 0 ? '' : ` ${index + 1}`}`) }))
}

/** The library's name with the ending of the copy it gave: a HEIC photo comes as a JPEG. */
function nameFor(uri: string, name: string | null | undefined, otherwise: string): string {
  const ending = extensionOf(uri)
  const base = name?.replace(/\.[^.]+$/, '') || otherwise
  return `${base}.${ending === 'jpeg' ? 'jpg' : ending}`
}

export function attachment(uri: string, name: string): PhoneAttachment {
  // Expo's file is a `Blob` in all that sending one asks of it.
  return { id: uuid(), name, uri, data: new File(uri) as unknown as Blob }
}

/** Asks for files. None when you changed your mind; throws with what to do when the phone said no. */
export async function attachFrom(source: Source): Promise<PhoneAttachment[]> {
  const ms = stopwatch()
  const files = (await inWords[source]()).map(({ uri, name }) => attachment(uri, name))
  watch('attach.picked', { from: source, files: files.length, kb: Math.round(files.reduce((sum, file) => sum + file.data.size, 0) / 1024), kinds: [...new Set(files.map((file) => extensionOf(file.name)))].join(' '), ms: ms() })
  return files
}
