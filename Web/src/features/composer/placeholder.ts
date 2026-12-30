import { approvalPlaceholder } from '@/features/composer/approvalKeys'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { RoomThread } from '@/model/rooms/RoomThread'

/** What the empty box says: what a message would do now. Short, as a Bot's name can be long and a phone's box narrow. */
export function composerPlaceholder(thread: ChatThread, agentName: string, isSide = false): string {
  // The word the gateway's capsule, the chat's header and the profile use meanwhile.
  if (!thread.isAttached) return thread.canHold ? 'Connecting… Messages queue' : 'Connecting…'
  if (thread.approvals.length > 0) return approvalPlaceholder
  if (thread.questionTheBoxAnswers) return `Answer ${agentName}`
  if (thread.state.isRunning) return `Tell ${agentName} more`
  return isSide ? `Message ${agentName} on the side` : `Ask ${agentName}`
}

/** A room's: who a message goes to when it names nobody. */
export function roomPlaceholder(room: RoomThread): string {
  if (room.approvals.length > 0) return approvalPlaceholder
  return (room.settings?.routing ?? 'everyone') === 'everyone' ? 'Ask everyone, or @ one Bot' : 'Ask the room, or @ one Bot'
}

/** Why a room takes no message now, with what happens to what you wrote; `null` when it does. */
export function roomCantSend(room: RoomThread, name: string, gateway: { isDemo: boolean; linkState: { kind: string } }): string | null {
  if (room.canSend) return null
  if (gateway.isDemo) return 'Rooms in the demo don’t take messages. Connect your own gateway to talk to a room.'
  if (gateway.linkState.kind !== 'online') return `${name} is reconnecting. What you wrote stays here; send it once it’s back.`
  return room.driverRunning ? 'The room is still loading. What you wrote stays here.' : 'The gateway’s room service isn’t running, so Bots won’t answer. What you wrote stays here.'
}
