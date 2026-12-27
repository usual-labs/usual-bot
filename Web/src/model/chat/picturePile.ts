/**
 * Port of UsualUI/Thread/PictureRun.swift and PicturePile.swift's geometry: pictures that came
 * together in a reply show as one fanned pile, the first upright in front, the next two turned
 * behind it, and a count.
 */

export interface PileSize {
  width: number
  height: number
}

/** A picture's size in a message until its own is known, and the most it takes. */
export const picturePlaceholder: PileSize = { width: 240, height: 160 }
export const pictureLimit: PileSize = { width: 420, height: 360 }

/** `pixels` at its own size, no bigger than a message's pictures get. */
export function pictureSize(pixels: PileSize | null): PileSize {
  if (!pixels || pixels.width <= 0 || pixels.height <= 0) return picturePlaceholder
  const scale = Math.min(1, pictureLimit.width / pixels.width, pictureLimit.height / pixels.height)
  return { width: Math.round(pixels.width * scale), height: Math.round(pixels.height * scale) }
}

export type RunPart<T> = { kind: 'one'; part: T } | { kind: 'pile'; parts: T[] }

/** Gathers two or more pictures next to each other; everything else stays by itself. */
export function gatherPictures<T>(parts: readonly T[], isPicture: (part: T) => boolean): RunPart<T>[] {
  const gathered: RunPart<T>[] = []
  let run: T[] = []
  const flush = () => {
    if (run.length >= 2) gathered.push({ kind: 'pile', parts: run })
    else gathered.push(...run.map((part) => ({ kind: 'one', part }) as const))
    run = []
  }
  for (const part of parts) {
    if (isPicture(part)) run.push(part)
    else {
      flush()
      gathered.push({ kind: 'one', part })
    }
  }
  flush()
  return gathered
}

export interface TurnedCard {
  /** Which picture it shows. */
  picture: number
  degrees: number
  x: number
  y: number
}

/** The cards behind the first, back to front. */
export function turnedCards(count: number): TurnedCard[] {
  const back = { degrees: 5, x: 2, y: 2 }
  if (count >= 3) return [{ picture: 2, ...back }, { picture: 1, degrees: -4, x: -1, y: 3 }]
  return count === 2 ? [{ picture: 1, ...back }] : []
}

/** The room the turned cards' corners take above and below the front one. */
export function pileRoom(front: PileSize, count: number): { above: number; below: number } {
  let top = 0
  let bottom = front.height
  for (const card of turnedCards(count)) {
    const angle = (card.degrees * Math.PI) / 180
    const reach = (Math.abs(Math.sin(angle)) * front.width + Math.cos(angle) * front.height) / 2
    const middle = front.height / 2 + card.y
    top = Math.min(top, middle - reach)
    bottom = Math.max(bottom, middle + reach)
  }
  return { above: Math.ceil(0 - top), below: Math.ceil(bottom - front.height) }
}

export const pileLabel = (count: number): string => `${count} pictures`
