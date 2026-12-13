/**
 * Port of HermesKit/Chat/Transcript.swift's tool-step handling: how a tool call's events change the
 * activity item it's shown in. `ThreadState` calls these; items are replaced, never changed in place.
 */
import { bool, field, int, nonBlank, num, str } from '@/gateway/json'
import { readCommand } from '@/model/chat/botCommand'
import { readSpeech } from '@/model/chat/spokenAudio'
import { readSources } from '@/model/chat/webSources'
import type { StepState, ToolStep, TranscriptItem } from '@/model/chat/transcriptItem'

/**
 * The gateway's rule for a call the user must see failed (`_tool_result_needs_user`): `terminal`
 * reports a failed command as a non-zero `exit_code` with no error string.
 */
export function stepFailed(result: unknown): boolean {
  if (result === undefined || result === null) return false
  if (bool(field(result, 'success')) === false || bool(field(result, 'ok')) === false) return true
  if (nonBlank(str(field(result, 'error'))) !== undefined) return true
  const code = int(field(result, 'exit_code'))
  return code !== undefined && code !== 0
}

/** `items` with the step `payload.tool_id` names changed by `change`, newest first; `null` when there's no such step. */
export function withStep(items: readonly TranscriptItem[], payload: unknown, change: (step: ToolStep) => void): TranscriptItem[] | null {
  const id = str(field(payload, 'tool_id'))
  if (id === undefined) return null
  for (let index = items.length - 1; index >= 0; index--) {
    const content = items[index].content
    if (content.kind !== 'activity') continue
    const stepIndex = content.steps.findIndex((step) => step.id === id)
    if (stepIndex < 0) continue
    const step = { ...content.steps[stepIndex] }
    change(step)
    const steps = content.steps.map((existing, at) => (at === stepIndex ? step : existing))
    return items.map((item, at) => (at === index ? { ...item, content: { kind: 'activity', steps } } : item))
  }
  return null
}

/** When a turn ends, no step can still be running. */
export function finishedSteps(items: readonly TranscriptItem[], state: StepState): TranscriptItem[] {
  return items.map((item) => {
    const content = item.content
    if (content.kind === 'botAsk' && content.ask.state === 'running') return { ...item, content: { kind: 'botAsk', ask: { ...content.ask, state } } }
    if (content.kind !== 'activity' || !content.steps.some((step) => step.state === 'running')) return item
    const steps = content.steps.map((step) => (step.state === 'running' ? { ...step, state, progress: undefined } : step))
    return { ...item, content: { kind: 'activity', steps } }
  })
}

/** The step a `tool.start` begins. `fallbackId` for one without a `tool_id`. */
export function startedStep(payload: unknown, fallbackId: string): ToolStep {
  const step: ToolStep = {
    id: str(field(payload, 'tool_id')) ?? fallbackId,
    name: str(field(payload, 'name')) ?? 'tool',
    context: str(field(payload, 'context')) ?? '',
    state: 'running'
  }
  readSpeech(step, field(payload, 'args'))
  readCommand(step, field(payload, 'args'))
  readSources(step, field(payload, 'args'))
  return step
}

/** What a `tool.progress` says: its message, or else its percent. */
export function progressText(payload: unknown): string | undefined {
  const percent = num(field(payload, 'percent'))
  return nonBlank(str(field(payload, 'message'))) ?? (percent === undefined ? undefined : `${Math.trunc(percent)}%`)
}
