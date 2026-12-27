/** Port of UsualUI/Thread/TurnFailureCard.swift's `LostTurnCard`: a turn the gateway lost when it stopped partway through it. The chat's queue waits behind it until it's let go. */
import { History } from 'lucide-react'
import { CardActions, CardButton, CardSurface, CardTitle } from '@/features/thread/cards/Card'
import type { LostTurn } from '@/model/chat/lostTurn'

export const lostTurnTitle = 'Lost in a gateway restart'

export function LostTurnCard({ turn, disabled, onDiscard }: { turn: LostTurn; disabled: boolean; onDiscard: () => void }) {
  const text = turn.text.trim()
  return (
    <CardSurface label={lostTurnTitle}>
      <CardTitle icon={History}>{lostTurnTitle}</CardTitle>
      {text !== '' && <p className="line-clamp-3 text-[13px] text-ink select-text">“{text}”</p>}
      <p className="text-[13px] text-secondary-ink">The gateway restarted mid-reply, so this may not have finished. Discard it to send what’s waiting.</p>
      <CardActions>
        <CardButton prominent disabled={disabled} title={disabled ? 'Not connected to the gateway.' : undefined} onClick={onDiscard}>
          Discard
        </CardButton>
      </CardActions>
    </CardSurface>
  )
}
