/** A picture you choose for a Bot, as Hermes keeps it: the middle square, 256 pixels, a PNG. */
import * as DocumentPicker from 'expo-document-picker'
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator'
import * as ImagePicker from 'expo-image-picker'
import { middleSquare, pictureEdge } from '@/model/bots/botPictureFile'
import { stopwatch, watch } from '@/model/watch/watch'
import { sayProblem } from '../kit/dialogs'
import type { MenuEntry } from '../kit/Menu'
import { icon } from '../kit/symbols'

/** A picture as a data URL, or `null` for a file that isn't one. */
export async function preparePicture(uri: string): Promise<string | null> {
  const ms = stopwatch()
  try {
    // Drawing it turns a sideways photo upright.
    const whole = await ImageManipulator.manipulate(uri).renderAsync()
    const { x, y, side } = middleSquare(whole.width, whole.height)
    const square = await ImageManipulator.manipulate(whole).crop({ originX: x, originY: y, width: side, height: side }).resize({ width: pictureEdge, height: pictureEdge }).renderAsync()
    const { base64 } = await square.saveAsync({ format: SaveFormat.PNG, base64: true })
    watch('picture.prepared', { ms: ms(), kb: Math.round((base64?.length ?? 0) / 1366) })
    return base64 ? `data:image/png;base64,${base64}` : null
  } catch {
    watch('problem.picture', { ms: ms() })
    return null
  }
}

async function pick(from: 'photos' | 'files'): Promise<string | null> {
  if (from === 'photos') return (await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'] })).assets?.[0]?.uri ?? null
  return (await DocumentPicker.getDocumentAsync({ type: 'image/*', copyToCacheDirectory: true })).assets?.[0]?.uri ?? null
}

/** Photos or Files, and then `use` gets the picture. */
export function pictureEntries(use: (picture: string) => void): MenuEntry[] {
  const choose = (from: 'photos' | 'files') => async () => {
    const uri = await pick(from)
    if (!uri) return
    const picture = await preparePicture(uri)
    if (picture) use(picture)
    else sayProblem('That file isn’t a picture Usual Bot can read.')
  }
  return [
    { kind: 'item', label: 'Photos', icon: icon('photo.on.rectangle'), onSelect: () => void choose('photos')() },
    { kind: 'item', label: 'Files', icon: icon('folder'), onSelect: () => void choose('files')() }
  ]
}
