import { linkNote } from '@/gateway/linkStatus'
import { useDelayedNote } from '@/features/shell/LinkNotes'
import { useSecondsSince } from '@/features/shell/NameLine'
import type { ChatThread } from '@/model/chat/ChatThread'
import { type ChatStatus, spokenStatus, statusDetail, statusOf } from '@/model/chat/chatStatus'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'

/** A chat's status now, with its time in words kept current; `null` at rest. */
export function useChatStatus(gateway: GatewayModel, thread: ChatThread): { status: ChatStatus; detail: string | null; spoken: string } | null {
  useModel(gateway)
  useModel(thread)
  const status = statusOf(thread, useDelayedNote(linkNote(gateway.linkState, thread.isCatchingUp)))
  const seconds = useSecondsSince(status?.since ?? null)
  return status && { status, detail: statusDetail(status, seconds), spoken: spokenStatus(status, seconds) }
}

/** Another Bot's turn shows inside its own folded line, so the end of the chat doesn't say it again. */
export const isInAnExchange = (thread: ChatThread, { kind }: ChatStatus) => thread.state.isRunning && thread.turnIsForABot && (kind === 'working' || kind === 'typing')
