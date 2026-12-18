/**
 * Port of UsualUI/Thread/RewindConfirmation.swift's `RewindRequest`: a change that takes messages
 * out of a chat for good, waiting for your yes. An edit of one of your messages, or the last reply
 * asked again. Asked only when more than the last exchange goes, or when the Bot acted in what goes
 * (`needsConfirmation`).
 */
import type { RewindCost } from '@/model/chat/threadEdit'
import type { TranscriptItem } from '@/model/chat/transcriptItem'

export type RewindKind = { kind: 'edit'; item: TranscriptItem; text: string } | { kind: 'tryAgain' }

export interface RewindRequest {
  request: RewindKind
  cost: RewindCost
}

export function rewindTitle({ request, cost }: RewindRequest): string {
  if (request.kind === 'tryAgain') return 'Try this reply again?'
  if (!cost.reachesBack) return 'Replace your last message?'
  if (cost.messages === 1) return 'Replace this message and remove the one after it?'
  return `Replace this message and remove the ${cost.messages} after it?`
}

/** What goes, that it can't come back, and what a rewind doesn't reach: the Bot's own actions. */
export function rewindMessage({ request, cost }: RewindRequest, agentName: string): string {
  const lines: string[] = []
  if (request.kind === 'tryAgain') lines.push(`${agentName}’s reply is removed, and it answers your message again.`)
  else if (!cost.reachesBack) lines.push(`${agentName}’s reply is removed, and it answers your new message.`)
  else lines.push(`The chat goes back to this message, and ${agentName} answers your new one. What’s removed can’t be brought back.`)
  if (cost.fromHermes === 1) lines.push('One of them came from Hermes itself, such as a routine’s result.')
  else if (cost.fromHermes > 1) lines.push(`${cost.fromHermes} of them came from Hermes itself, such as a routine’s result.`)
  if (cost.steps > 0) {
    lines.push(`${agentName} already acted on what’s removed, such as running commands or changing files. That stays done, and it may do it again.`)
  } else {
    lines.push(`Anything ${agentName} already did stays done: files it changed, commands it ran, messages it sent.`)
  }
  return lines.join('\n\n')
}

export function rewindConfirmLabel({ request, cost }: RewindRequest): string {
  if (request.kind === 'tryAgain') return 'Try Again'
  return cost.reachesBack ? 'Replace and Remove' : 'Replace'
}

export function rewindCancelLabel({ request }: RewindRequest): string {
  return request.kind === 'tryAgain' ? 'Cancel' : 'Keep Editing'
}

/** What the message box says while you edit, so what sending removes is in view before you send. */
export function editingLabel(cost: RewindCost | null): string {
  if (!cost || !cost.reachesBack) return 'Editing your last message'
  return cost.messages === 1 ? 'Editing a message. The one after it goes too.' : `Editing a message. The ${cost.messages} after it go too.`
}
