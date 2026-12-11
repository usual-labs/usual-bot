/**
 * Port of HermesKit/Rooms/RoomThread.swift's `RoomApproval` and the retries `groups.state` lists:
 * what a room's Bots wait on you for.
 */
import { at, field, int, rows, str } from '@/gateway/json'
import type { ApprovalChoice, ApprovalPrompt } from '@/model/chat/prompts'

/** A room Bot waiting for your OK on a command (`groups.state` → `pending_actions`). */
export interface RoomApproval {
  /** The request ID: `prompt.id`. */
  id: string
  memberId: string
  taskId: string
  executionGeneration: number
  prompt: ApprovalPrompt
}

export function parseRoomApproval(action: unknown): RoomApproval | null {
  const memberId = str(field(action, 'member_id'))
  const taskId = str(field(action, 'task_id'))
  const generation = int(field(action, 'execution_generation'))
  const requestId = str(field(action, 'request_id')) ?? str(at(action, 'approval', 'request_id'))
  if (str(field(action, 'kind')) !== 'approval' || memberId === undefined || taskId === undefined || generation === undefined || requestId === undefined) return null
  const approval = field(action, 'approval')
  // The room service only accepts "once" and "deny".
  const choices = rows(field(approval, 'choices')).filter((choice): choice is ApprovalChoice => choice === 'once' || choice === 'deny')
  return {
    id: requestId,
    memberId,
    taskId,
    executionGeneration: generation,
    prompt: {
      id: requestId,
      sessionId: str(field(action, 'session_id')) ?? '',
      command: str(field(approval, 'command')) ?? '',
      description: str(field(approval, 'description')) ?? '',
      choices: choices.length === 0 ? ['once', 'deny'] : choices
    }
  }
}

/** A turn that stopped partway, as `pending_actions` lists it: run again (`retry`) or only dismissed (`discard`). */
export interface RoomRetryAction {
  taskId: string
  /** Hermes can't tell whether the turn finished: it can only be dismissed. */
  dismissOnly: boolean
  /** What retrying or dismissing it must name, where the gateway reported it. */
  task: { member: string; generation: number } | null
}

export function parseRetryAction(action: unknown): RoomRetryAction | null {
  const kind = str(field(action, 'kind'))
  const taskId = str(field(action, 'task_id'))
  if ((kind !== 'retry' && kind !== 'discard') || taskId === undefined) return null
  const member = str(field(action, 'member_id'))
  const generation = int(field(action, 'execution_generation'))
  return { taskId, dismissOnly: kind === 'discard', task: member !== undefined && generation !== undefined ? { member, generation } : null }
}
