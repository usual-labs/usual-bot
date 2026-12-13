/**
 * Port of the row text in UsualUI/Terminal/BotCommandsView.swift, and the "in use" test behind the
 * computer and browser toolbar buttons in UsualUI/Thread/ThreadToolbar.swift. Reading the commands
 * out of a chat is core-chat's (`@/model/chat/botCommand`).
 */
import type { ToolStep, TranscriptItem } from '@/model/chat/transcriptItem'

/** A running step of the newest activity whose tool name passes `test`: the computer or the browser in use right now. */
export function isUsingTool(items: readonly TranscriptItem[], isRunning: boolean, test: (name: string) => boolean): boolean {
  const last = items[items.length - 1]?.content
  return isRunning && last?.kind === 'activity' && last.steps.some((step) => step.state === 'running' && test(step.name))
}

/** How a command ended, as the drawer says it. `null` for a command that finished with nothing to say. */
export function commandEnding(step: ToolStep): string | null {
  const seconds = typeof step.duration === 'number' ? step.duration.toFixed(1) : null
  if (step.state === 'running') return step.progress ? `Running · ${step.progress}` : 'Running…'
  if (typeof step.exitCode === 'number') return seconds ? `exit ${step.exitCode} · ${seconds}s` : `exit ${step.exitCode}`
  if (step.state === 'failed') return 'Failed'
  return null
}
