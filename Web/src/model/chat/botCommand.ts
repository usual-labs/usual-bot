/**
 * Port of HermesKit/Chat/BotCommand.swift.
 *
 * The commands a Bot ran with Hermes's `terminal` tool, for the terminal drawer's list.
 */
import { field, int, nonBlank, str } from '@/gateway/json'
import type { ToolStep, TranscriptItem } from '@/model/chat/transcriptItem'

export const terminalToolName = 'terminal'
/** What a command printed, kept from its end: a long build log is mostly noise, and the offline cache keeps every step. */
export const outputLimit = 8_000

/** The output as kept: the last `outputLimit` characters, starting at a line. */
export function keptOutput(output: string): string {
  if (output.length <= outputLimit) return output
  const tail = output.slice(-outputLimit)
  const newline = tail.indexOf('\n')
  return newline < 0 ? tail : tail.slice(newline + 1)
}

/** Reads a `terminal` call's command from its `args`, and its output and exit code from its `result` (`{"output", "exit_code", "error"}`). */
export function readCommand(step: ToolStep, args: unknown, result?: unknown): void {
  if (step.name !== terminalToolName) return
  const text = nonBlank(str(field(args, 'command')))
  if (text !== undefined) step.command = text
  if (result === undefined || result === null) return
  const printed = str(field(result, 'output')) ?? str(result)
  const error = nonBlank(str(field(result, 'error')))
  const output = [nonBlank(printed), error].filter((part): part is string => part !== undefined).join('\n')
  if (output !== '') step.output = keptOutput(output)
  const code = int(field(result, 'exit_code'))
  if (code !== undefined) step.exitCode = code
  else delete step.exitCode
}

/** What ran: the full command when the gateway sent it, else its preview. */
export function commandLine(step: ToolStep): string {
  return step.command ?? step.context
}

/** Every `terminal` call in the chat as loaded, oldest first, with when it was shown. */
export function terminalCommands(items: readonly TranscriptItem[]): Array<{ step: ToolStep; date: number | null }> {
  return items.flatMap((item) =>
    item.content.kind === 'activity' ? item.content.steps.filter((step) => step.name === terminalToolName).map((step) => ({ step, date: item.date })) : []
  )
}

/** The running turn is running a command right now. */
export function isRunningCommand(items: readonly TranscriptItem[], isRunning: boolean): boolean {
  const last = items[items.length - 1]?.content
  return isRunning && last?.kind === 'activity' && last.steps.some((step) => step.state === 'running' && step.name === terminalToolName)
}
