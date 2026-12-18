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
  if (!canRetry) {
    const who = agentName ?? 'the Bot'
    return { title, detail: `Hermes can’t tell whether ${who} finished, so it can’t try again. Dismiss it to carry on.` }
  }
  const work = `${agentName ?? 'The Bot'} may have done part of the work, so trying again can repeat it.`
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
      ? 'Hermes stops a discussion after a few rounds of Bots replying to each other, so they don’t go round in circles.'
      : 'Hermes stops a discussion after a number of replies to one message, so the Bots don’t go round in circles.'
  return `${why} ${left === 1 ? 'Continue gives them as many again, for the last time.' : 'Continue gives them as many again.'}`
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
        <CardButton prominent disabled={!canContinue || unavailable !== null} onClick={onContinue} aria-description="Lets the Bots keep discussing your last message">
          Continue
        </CardButton>
        <CardButton onClick={onLeave} aria-description="Hides this. The Bots stay stopped.">
          Leave It
        </CardButton>
      </LeadingActions>
    </CardSurface>
  )
}
