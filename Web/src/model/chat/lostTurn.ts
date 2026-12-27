/**
 * Port of HermesKit/Chat/ChatThread+Failures.swift's `LostTurn`: a turn the gateway was running when
 * it stopped, in a crash or a restart. Hermes can't tell whether it finished, never runs it again, and
 * holds the chat's queue behind it until someone lets it go (`prompt.resolve_unknown`), here or in the
 * official app.
 */
import { field, int, str } from '@/gateway/json'

export const lostTurnTitle = 'Lost in a gateway restart'
export const lostTurnNote = 'The gateway restarted mid-reply, so this may not have finished. Discard it to send what’s waiting.'

export interface LostTurn {
  /** The gateway's admission ID. */
  id: string
  /** What was asked, without its files; empty for a picture sent alone. */
  text: string
  generation: number | null
}

/** A `pending` row listed `unknown`. */
export function parseLostTurn(row: unknown): LostTurn | null {
  const id = str(field(row, 'admission_id'))?.trim()
  if (!id) return null
  return { id, text: str(field(row, 'text')) ?? '', generation: int(field(row, 'execution_generation')) ?? null }
}
