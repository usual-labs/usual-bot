/**
 * How small a video is made before it's sent, as `HermesKit/Chat/VideoSteps.swift`. One as shot is
 * far over any upload limit (about 60 MB a minute at 1080p, several times that at 4K); at a fixed
 * rate its size follows from its length.
 */
import type { VideoStep } from '../../modules/phone-parts'

/** 720p: about 2 minutes 25 seconds in a chat's 50 MB, 40 seconds in a room's 15 MB. */
export const hd: VideoStep = { longSide: 1280, shortSide: 720, videoBits: 2_500_000, audioBits: 128_000 }
/** 540p: about 4½ minutes in a chat, 80 seconds in a room. */
export const sd: VideoStep = { longSide: 960, shortSide: 540, videoBits: 1_200_000, audioBits: 96_000 }
const steps = [hd, sd]

/** Room for the encoder running over its rate and for the file's own structure. */
const headroom = 1.1
const bytesPerSecond = (step: VideoStep) => ((step.videoBits + step.audioBits) / 8) * headroom

/** The first it fits in, so a short clip keeps the better picture; after `tried`, which came out too large. Nothing when none is small enough. */
export function stepFor(seconds: number, budget: number, tried?: VideoStep): VideoStep | null {
  return steps.slice(tried ? steps.indexOf(tried) + 1 : 0).find((step) => seconds * bytesPerSecond(step) <= budget) ?? null
}

/** The longest video that can go in `budget` bytes at all. */
export const longestSeconds = (budget: number): number => budget / bytesPerSecond(sd)

export function tooLong(budget: number, withOthers = false): string {
  return `That video is too long to send${withOthers ? ' with what’s attached' : ''}. ${fits(longestSeconds(budget))}`
}

/** Whole minutes, rounded down, or tens of seconds under a minute. */
export function fits(seconds: number): string {
  const minutes = Math.floor(seconds / 60)
  if (minutes >= 1) return `About ${minutes} minute${minutes === 1 ? '' : 's'} fits.`
  return `About ${Math.max(10, Math.floor(seconds / 10) * 10)} seconds fits.`
}
