/**
 * Port of the one-sound-at-a-time rule between UsualUI's `MediaPlayback` and `ReadAloud`: whatever
 * starts making a sound says so here, and everything else that plays stops. A voice memo stops a
 * reading, a reading pauses a voice memo, and a call stops both.
 */
type Listener = (owner: string) => void

const listeners = new Set<Listener>()

/** `owner` is about to play: everyone else stops. */
export function claimSound(owner: string) {
  for (const listener of [...listeners]) listener(owner)
}

/** Hears every claim; ignore your own. Returns what stops listening. */
export function onSoundClaimed(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
