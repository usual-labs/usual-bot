/** Port of the levels in UsualUI/Thread/DictationControls.swift's `DictationWaveform`. */

/** Levels at or below this are room noise: a dot. */
const quiet = 0.12
/** Levels from this up fill the height. */
const loud = 0.55

/**
 * A bar's share of the height for a microphone level. Speech mostly sits low on that scale, so the
 * range between `quiet` and `loud` is stretched over the whole height, and the square root lifts
 * soft speech clear of the dots.
 */
export function barHeight(level: number): number {
  return Math.sqrt((Math.min(Math.max(level, quiet), loud) - quiet) / (loud - quiet))
}

/** As many bars as fill push to talk’s pill. */
export const pillBars = 64
