/** Port of UsualUI/Call/CallSession.swift's `CallClock`: how long a call has been up. */
import type { CallPhase } from '@/model/voice/callThread'

export class CallClock {
  private connectedAt: number | null = null
  private stoppedAt: number | null = null

  /** The call came up: a call that failed or ended while connecting has no time. */
  get cameUp(): boolean {
    return this.connectedAt !== null
  }

  take(phase: CallPhase['kind'], now = Date.now()) {
    if (phase === 'starting') return
    if (phase === 'failed' || phase === 'ended') {
      if (this.connectedAt !== null && this.stoppedAt === null) this.stoppedAt = now
      return
    }
    if (this.connectedAt === null) this.connectedAt = now
    // Back up after a failure (Use On-device): the time it was down doesn't count.
    else if (this.stoppedAt !== null) this.connectedAt += now - this.stoppedAt
    this.stoppedAt = null
  }

  /** Whole seconds up, at `now`; `null` before the call came up. */
  seconds(now = Date.now()): number | null {
    if (this.connectedAt === null) return null
    return Math.max(0, Math.floor(((this.stoppedAt ?? now) - this.connectedAt) / 1000))
  }
}

/** `1:12`, and `1:02:03` past an hour. */
export function callClock(seconds: number): string {
  const two = (value: number) => String(value).padStart(2, '0')
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor(seconds / 60) % 60
  return hours > 0 ? `${hours}:${two(minutes)}:${two(seconds % 60)}` : `${minutes}:${two(seconds % 60)}`
}

/** "1 minute, 12 seconds", for a screen reader. */
export function spokenClock(seconds: number): string {
  const parts: Array<[number, string]> = [
    [Math.floor(seconds / 3600), 'hour'],
    [Math.floor(seconds / 60) % 60, 'minute'],
    [seconds % 60, 'second']
  ]
  const said = parts.filter(([count]) => count > 0).map(([count, unit]) => `${count} ${unit}${count === 1 ? '' : 's'}`)
  return said.length > 0 ? said.join(', ') : '0 seconds'
}
