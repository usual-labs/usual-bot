/**
 * What a chat's Bot left running: commands, and helpers. The chat says only that something runs, in
 * the line under its name; the Bot's profile lists each with its own Stop.
 */
import { type BackgroundProcess, processTail } from '@/model/chat/backgroundProcess'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { Helper } from '@/model/chat/liveActivity'

/** The line for any number of them: no command, which reads as code. */
export const backgroundWords = 'Running in background'

export interface RunningWork {
  processes: readonly BackgroundProcess[]
  helpers: readonly Helper[]
  /** When the oldest began (ms); `null` when Hermes hasn't said. */
  since: number | null
}

const together = (processes: readonly BackgroundProcess[], helpers: readonly Helper[]): RunningWork | null => {
  if (processes.length + helpers.length === 0) return null
  const starts = [...processes, ...helpers].flatMap(({ startedAt }) => startedAt ?? [])
  return { processes, helpers, since: starts.length === 0 ? null : Math.min(...starts) }
}

const runningHelpers = (thread: ChatThread) => thread.state.live.helpers.filter((helper) => helper.status === 'running')

/** Everything running now, for the profile. */
export const runningWork = (thread: ChatThread): RunningWork | null => together(thread.runningProcesses, runningHelpers(thread))

/** What runs besides the reply: while one runs its helpers are part of it, and those left once it ends work in the background. */
export const backgroundWork = (thread: ChatThread): RunningWork | null => together(thread.runningProcesses, thread.state.isRunning ? [] : runningHelpers(thread))

/** A script the command runs, by its file's name. */
const script = /(?:^|[\s"'=(;|&/])([\w.-]+\.(?:sh|bash|zsh|py|mjs|cjs|js|ts|rb|pl|php))(?=$|[\s"');|&])/

/** What a line calls a command: the script it runs, or its first line without the folder it starts in. */
export function processName(process: Pick<BackgroundProcess, 'command'>): string {
  const { command } = process
  const file = script.exec(command)?.[1]
  if (file) return file
  const line = command.trim().split('\n')[0]?.replace(/^cd\s+(?:"[^"]*"|'[^']*'|\S+)\s*(?:&&|;)\s*/, '').trim()
  return line || 'A command'
}

/** The last line a command printed. */
export function lastLine(process: Pick<BackgroundProcess, 'output'>): string | null {
  return processTail(process.output)?.split('\n').at(-1) ?? null
}

export function isStopping(thread: ChatThread, item: BackgroundProcess | Helper): boolean {
  return 'command' in item ? thread.stoppingProcesses.has(item.id) : thread.busyHelpers.has(item.id)
}

/** Whether Stop reaches it now: not offline, nor a helper on a gateway that can't stop one. */
export function canStop(thread: ChatThread, item: BackgroundProcess | Helper): boolean {
  return 'command' in item ? thread.isAttached || thread.isDemo : thread.canControl(item)
}

export function stopWork(thread: ChatThread, item: BackgroundProcess | Helper) {
  if (!canStop(thread, item)) return
  if ('command' in item) thread.stopProcess(item.id)
  else thread.stopHelper(item.id)
}

export function stopAll(thread: ChatThread, work: RunningWork) {
  for (const item of [...work.processes, ...work.helpers]) stopWork(thread, item)
}
