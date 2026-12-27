/**
 * Port of UsualUI/Contacts/RailHoverCard.swift's `RailHover` and `RailHoverPlacement`: when the
 * rail's card shows, for which chat, and where. The first waits a moment; once one shows the next
 * comes at once, so you can run the pointer down the rail and read each chat. It goes at once when
 * the pointer leaves, and after a click, a key, a scroll or a drag it stays away from that chat
 * until the pointer goes to another.
 */
export type RailPhase = { kind: 'idle' } | { kind: 'waiting' | 'showing' | 'dismissed'; id: string }

export const railHoverDelayMs = 150
/** The gap between two avatars, which the pointer crosses on its way to the next. */
export const railHoverWarmthMs = 300

export class RailHover {
  phase: RailPhase = { kind: 'idle' }
  /** Whether the card showing came after the wait, and so fades in. Running down the rail, the next card takes its place at once. */
  fadesIn = false
  private under: string | null = null
  /** Until when a card that just went makes the next one show at once. */
  private warmUntil = 0

  get shown(): string | null {
    return this.phase.kind === 'showing' ? this.phase.id : null
  }

  /** Whether it waits or shows, and so watches for what puts it away. */
  get isActive(): boolean {
    return this.phase.kind === 'waiting' || this.phase.kind === 'showing'
  }

  /** The pointer is on chat `id`'s row, or on none. Answers `true` when a card starts waiting for `fire`. */
  pointer(id: string | null, now: number): boolean {
    if (id === this.under) return false
    if (this.under !== null) this.leave(this.under, now)
    this.under = id
    return id !== null && this.enter(id, now)
  }

  private enter(id: string, now: number): boolean {
    if (now < this.warmUntil) {
      this.phase = { kind: 'showing', id }
      this.fadesIn = false
      return false
    }
    this.phase = { kind: 'waiting', id }
    return true
  }

  private leave(id: string, now: number) {
    if (this.phase.kind === 'idle' || this.phase.id !== id) return
    if (this.phase.kind === 'showing') this.warmUntil = now + railHoverWarmthMs
    this.phase = { kind: 'idle' }
  }

  /** The wait for chat `id` is over. */
  fire(id: string) {
    if (this.phase.kind !== 'waiting' || this.phase.id !== id) return
    this.phase = { kind: 'showing', id }
    this.fadesIn = true
  }

  /** A click, key, scroll or drag, or the window went to the back. */
  dismiss() {
    this.warmUntil = 0
    if (this.phase.kind === 'waiting' || this.phase.kind === 'showing') this.phase = { kind: 'dismissed', id: this.phase.id }
  }
}

interface Box {
  left: number
  top: number
  width: number
  height: number
}

export const railCard = { gap: 10, margin: 8, mostWidth: 286 } as const

/** Where the card goes: right of the hovered avatar's tile, centred on it, and moved up or down rather than cut off by the window's edge. */
export function railCardPlace(card: { width: number; height: number }, tile: Box, window: { width: number; height: number }): { x: number; y: number } {
  const { gap, margin } = railCard
  const x = Math.max(margin, Math.min(tile.left + tile.width + gap, window.width - margin - card.width))
  const y = Math.max(margin, Math.min(tile.top + tile.height / 2 - card.height / 2, window.height - margin - card.height))
  return { x, y }
}
