import { linkNote } from '@/gateway/linkStatus'
import { useDelayedNote } from '@/features/shell/LinkNotes'
import { useSecondsSince } from '@/features/shell/NameLine'
import type { ChatThread } from '@/model/chat/ChatThread'
import { type ChatStatus, spokenStatus, statusDetail, statusOf } from '@/model/chat/chatStatus'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'

export interface StatusNow {
  status: ChatStatus
  detail: string | null
  spoken: string
}

function useStatus(gateway: GatewayModel, thread: ChatThread): ChatStatus | null {
  useModel(gateway)
  useModel(thread)
  return statusOf(thread, useDelayedNote(linkNote(gateway.linkState, thread.isCatchingUp)))
}

/** A chat's status now, with its time in words kept current; `null` at rest. */
export const useChatStatus = (gateway: GatewayModel, thread: ChatThread): StatusNow | null => useStatusTime(useStatus(gateway, thread))

/** What the row at the end of the chat says; `null` when there's no row. What waits on you is a card there already. */
export function useRowStatus(gateway: GatewayModel, thread: ChatThread): ChatStatus | null {
  const status = useStatus(gateway, thread)
  return status && status.kind !== 'needsYou' && !isInAnExchange(thread, status) ? status : null
}

/** A status with its time in words, kept current. */
export function useStatusTime(status: ChatStatus): StatusNow
export function useStatusTime(status: ChatStatus | null): StatusNow | null
export function useStatusTime(status: ChatStatus | null): StatusNow | null {
  const seconds = useSecondsSince(status?.since ?? null)
  return status && { status, detail: statusDetail(status, seconds), spoken: spokenStatus(status, seconds) }
}

/** Another Bot's turn shows inside its own folded line, so the end of the chat doesn't say it again. */
const isInAnExchange = (thread: ChatThread, { kind }: ChatStatus) => thread.state.isRunning && thread.turnIsForABot && (kind === 'working' || kind === 'typing')
