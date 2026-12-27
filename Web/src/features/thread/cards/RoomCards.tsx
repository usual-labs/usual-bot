/** Port of UsualUI/Room/RoomEditing.swift's `RetryCard` and `PauseCard`: a room's turns that stopped, and a discussion the gateway paused. */
import { CirclePause, RotateCcw } from 'lucide-react'
import type { PausedDiscussion } from '@/model/rooms/roomSettings'
import type { ReactNode } from 'react'
import { CardButton, CardNote, CardSurface, CardTitle } from '@/features/thread/cards/Card'

/** As on the Mac, a room card's buttons sit at its leading edge, under its words. */
function LeadingActions({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-2 pt-1">{children}</div>
}

/** Words for a reply that didn't finish. */
export function retryWording(agentName: string | null, canRetry: boolean, othersBusy: boolean): { title: string; detail: string } {
  const title = agentName ? `${agentName}’s reply didn’t finish` : 'A reply didn’t finish'
  if (!canRetry) return { title, detail: 'This may not have finished. Dismiss it to carry on.' }
  const work = 'Trying again can repeat work it already did.'
  return { title, detail: othersBusy ? `${work} Dismiss also stops the replies still running or waiting in this room.` : work }
}

/**
 * A room turn that stopped partway, and can be run again. On the legacy protocol Dismiss is
 * `groups.stop`, the only way the gateway lets go of it, and that stops every other turn in the
 * room too, so the card says so while there are any.
 */
export function RetryCard({ agentName, canRetry, othersBusy, onRetry, onDismiss }: { agentName: string | null; canRetry: boolean; othersBusy: boolean; onRetry: () => void; onDismiss: () => void }) {
  const { title, detail } = retryWording(agentName, canRetry, othersBusy)
  return (
    <CardSurface label={title}>
      <CardTitle icon={RotateCcw}>{title}</CardTitle>
      <CardNote>{detail}</CardNote>
      <LeadingActions>
        {canRetry && (
          <CardButton prominent onClick={onRetry}>
            Try Again
          </CardButton>
        )}
        <CardButton prominent={!canRetry} onClick={onDismiss}>
          Dismiss
        </CardButton>
      </LeadingActions>
    </CardSurface>
  )
}

/** Why the Bots stopped, and what Continue gives them. */
export function pauseDetail(limit: PausedDiscussion['limit'], left: number): string {
  const why =
    limit === 'rounds'
      ? 'They pause after a few rounds.'
      : 'They pause after a set number of replies.'
  return `${why} ${left === 1 ? 'Continue lets them go on one last time.' : 'Continue lets them go on.'}`
}

/**
 * A discussion the gateway paused at its cap, which can carry on. Unlike a reply that didn't
 * finish, nothing went wrong and nothing waits on you: the Bots were stopped from going round in
 * circles. It isn't shown beside a retry, which holds the room until it's answered.
 */
export function PauseCard({ limit, left, unavailable, canContinue, onContinue, onLeave }: { limit: PausedDiscussion['limit']; left: number; unavailable: string | null; canContinue: boolean; onContinue: () => void; onLeave: () => void }) {
  return (
    <CardSurface label="The Bots paused">
      <CardTitle icon={CirclePause} tinted={false}>
        The Bots paused
      </CardTitle>
      <CardNote>{pauseDetail(limit, left)}</CardNote>
      {unavailable && <p className="text-[13px] text-ink">{unavailable}</p>}
      <LeadingActions>
        <CardButton prominent disabled={!canContinue || unavailable !== null} onClick={onContinue} aria-description="Lets them go on">
          Continue
        </CardButton>
        <CardButton onClick={onLeave} aria-description="Hides this. The Bots stay paused.">
          Leave It
        </CardButton>
      </LeadingActions>
    </CardSurface>
  )
}
