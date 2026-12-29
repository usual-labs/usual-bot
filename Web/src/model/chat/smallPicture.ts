/**
 * When a chat shows a small copy of a picture instead of the picture, and how small. A browser unpacks a
 * whole picture to draw it at any size: a 5K screenshot takes 56 MB, and scrolling back through a chat
 * with many took more than a gigabyte.
 */
import { pictureLimit, type PileSize } from '@/model/chat/picturePile'

/** A copy has to save this much to be worth it. */
const worthIt = 1.5

/** The copy's size for a screen with `density` pixels to a point, or null when the picture is small enough as it is. */
export function smallSize(pixels: PileSize, density: number): PileSize | null {
  const scale = Math.min((pictureLimit.width * density) / pixels.width, (pictureLimit.height * density) / pixels.height)
  if (!(scale > 0) || scale * scale * worthIt > 1) return null
  return { width: Math.max(1, Math.round(pixels.width * scale)), height: Math.max(1, Math.round(pixels.height * scale)) }
}

const says = (bytes: Uint8Array, at: number, word: string) => [...word].every((letter, index) => bytes[at + index] === letter.charCodeAt(0))

/** Whether it moves, which a copy wouldn't: a GIF, or a WebP or PNG that says so. `bytes`: the file's first few thousand. */
export function isMoving(bytes: Uint8Array): boolean {
  if (says(bytes, 0, 'GIF8')) return true
  if (says(bytes, 0, 'RIFF') && says(bytes, 8, 'WEBPVP8X')) return (bytes[20] & 2) !== 0
  if (!says(bytes, 1, 'PNG')) return false
  for (let at = 8; at <= bytes.length - 4; at++) if (says(bytes, at, 'acTL')) return true
  return false
}
