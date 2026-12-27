import { Image } from 'react-native'
import { Directory, File, Paths } from 'expo-file-system'
import { avatarStyle } from '@/components/avatar/avatarStyle'

/** The characters' pictures, from the Apple apps' resources. Metro needs each named in full. */
const pictures: Record<string, number> = {
  atlas: require('@artwork/Avatars/avatar-atlas.png'),
  bento: require('@artwork/Avatars/avatar-bento.png'),
  bramble: require('@artwork/Avatars/avatar-bramble.png'),
  crumb: require('@artwork/Avatars/avatar-crumb.png'),
  doodle: require('@artwork/Avatars/avatar-doodle.png'),
  dot: require('@artwork/Avatars/avatar-dot.png'),
  drift: require('@artwork/Avatars/avatar-drift.png'),
  echo: require('@artwork/Avatars/avatar-echo.png'),
  fable: require('@artwork/Avatars/avatar-fable.png'),
  finch: require('@artwork/Avatars/avatar-finch.png'),
  fizz: require('@artwork/Avatars/avatar-fizz.png'),
  glint: require('@artwork/Avatars/avatar-glint.png'),
  huddle: require('@artwork/Avatars/avatar-huddle.png'),
  hush: require('@artwork/Avatars/avatar-hush.png'),
  kite: require('@artwork/Avatars/avatar-kite.png'),
  knoll: require('@artwork/Avatars/avatar-knoll.png'),
  loom: require('@artwork/Avatars/avatar-loom.png'),
  loop: require('@artwork/Avatars/avatar-loop.png'),
  lumen: require('@artwork/Avatars/avatar-lumen.png'),
  mallow: require('@artwork/Avatars/avatar-mallow.png'),
  miso: require('@artwork/Avatars/avatar-miso.png'),
  moss: require('@artwork/Avatars/avatar-moss.png'),
  mote: require('@artwork/Avatars/avatar-mote.png'),
  nori: require('@artwork/Avatars/avatar-nori.png'),
  nova: require('@artwork/Avatars/avatar-nova.png'),
  nudge: require('@artwork/Avatars/avatar-nudge.png'),
  orbit: require('@artwork/Avatars/avatar-orbit.png'),
  patch: require('@artwork/Avatars/avatar-patch.png'),
  pebble: require('@artwork/Avatars/avatar-pebble.png'),
  peris: require('@artwork/Avatars/avatar-peris.png'),
  pip: require('@artwork/Avatars/avatar-pip.png'),
  pogo: require('@artwork/Avatars/avatar-pogo.png'),
  puck: require('@artwork/Avatars/avatar-puck.png'),
  puddle: require('@artwork/Avatars/avatar-puddle.png'),
  quill: require('@artwork/Avatars/avatar-quill.png'),
  riff: require('@artwork/Avatars/avatar-riff.png'),
  rook: require('@artwork/Avatars/avatar-rook.png'),
  seal: require('@artwork/Avatars/avatar-seal.png'),
  sift: require('@artwork/Avatars/avatar-sift.png'),
  sprig: require('@artwork/Avatars/avatar-sprig.png'),
  sprocket: require('@artwork/Avatars/avatar-sprocket.png'),
  stitch: require('@artwork/Avatars/avatar-stitch.png'),
  tally: require('@artwork/Avatars/avatar-tally.png'),
  tempo: require('@artwork/Avatars/avatar-tempo.png'),
  tinker: require('@artwork/Avatars/avatar-tinker.png'),
  toggle: require('@artwork/Avatars/avatar-toggle.png'),
  tuck: require('@artwork/Avatars/avatar-tuck.png'),
  vellum: require('@artwork/Avatars/avatar-vellum.png'),
  wisp: require('@artwork/Avatars/avatar-wisp.png'),
  zippy: require('@artwork/Avatars/avatar-zippy.png')
}

/** The main Bot's, on white. */
export const mainPicture: number = require('@artwork/hermes-mark.png')

export const characterPicture = (character: string): number => pictures[character]!

/** The picture a Bot gets from its ID, the same one on every device. */
export function avatarPicture(id: string): number {
  return characterPicture(avatarStyle(id).character)
}

/** One of the app's own pictures as a file: `name` for what it's saved as when the app runs from a Mac. */
export async function assetFile(picture: number, name: string): Promise<string> {
  const { uri } = Image.resolveAssetSource(picture)!
  if (uri.startsWith('file:')) return uri
  const folder = new Directory(Paths.cache, 'avatars')
  folder.create({ idempotent: true, intermediates: true })
  return (await File.downloadFileAsync(uri, new File(folder, `${encodeURIComponent(name)}.png`), { idempotent: true })).uri
}
