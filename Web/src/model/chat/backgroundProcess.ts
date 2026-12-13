/**
 * Port of HermesKit/Chat/ChatThread+Processes.swift's `BackgroundProcess`, and `ProcessRow.tail` and
 * `RunTime.text` from UsualUI/Thread/ProcessesBar.swift: a background process the Bot started from
 * this chat that is still running, as `process.list` last said: what it runs, since when, and the end
 * of what it printed.
 */
import { field, num, str } from '@/gateway/json'

export interface BackgroundProcess {
  id: string
  command: string
  /** ms since 1970. */
  startedAt: number
  output: string
}

/** Enough of the output to show its last lines. The Webapp sends up to 32k characters. */
export const processOutputKept = 2000

/** The tail Hermes keeps can be pages of a watcher's polling; the last few lines say how it's going. */
export const processShownLines = 6

/** The command's first line, which is what a line about it names. */
export function processTitle(process: Pick<BackgroundProcess, 'command'>): string {
  return (process.command.split('\n')[0] ?? '').trim()
}

/** The Simple view's line for any number of them: no command, which reads as code. */
export const processesPlainSummary = 'Working in the background'

/** What's running, in a line: the command when there's one, how many otherwise. */
export function processesSummary(processes: readonly BackgroundProcess[]): string | null {
  if (processes.length === 0) return null
  if (processes.length === 1) {
    const title = processTitle(processes[0])
    return title === '' ? 'A command running in the background' : `Running ${title}`
  }
  return `${processes.length} commands running in the background`
}

/**
 * `process.list`'s running rows. The Webapp says when one started; the legacy gateway only how long
 * ago, which would move the start a second each read, so a process already known keeps its start.
 */
export function parseProcesses(processes: unknown, known: readonly BackgroundProcess[], now = Date.now()): BackgroundProcess[] {
  if (!Array.isArray(processes)) return []
  const starts = new Map(known.map((process) => [process.id, process.startedAt]))
  return processes.flatMap((row): BackgroundProcess[] => {
    const id = str(field(row, 'session_id'))
    if (str(field(row, 'status')) !== 'running' || id === undefined) return []
    const epoch = num(field(row, 'started_epoch'))
    const uptime = num(field(row, 'uptime_seconds'))
    const startedAt = epoch !== undefined ? epoch * 1000 : (starts.get(id) ?? (uptime !== undefined ? now - uptime * 1000 : now))
    const output = str(field(row, 'output_tail')) ?? str(field(row, 'output_preview')) ?? ''
    return [{ id, command: str(field(row, 'command')) ?? '', startedAt, output: output.slice(-processOutputKept) }]
  })
}

export function sameProcesses(lhs: readonly BackgroundProcess[], rhs: readonly BackgroundProcess[]): boolean {
  return lhs.length === rhs.length && lhs.every((process, index) => JSON.stringify(process) === JSON.stringify(rhs[index]))
}

/** The output's last non-empty lines, or `null` when it hasn't printed anything. */
export function processTail(output: string): string | null {
  const lines = output.split('\n').map((line) => line.trim())
  while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()
  const kept = lines.slice(-processShownLines)
  while (kept.length > 0 && kept[0] === '') kept.shift()
  return kept.length === 0 ? null : kept.join('\n')
}

/** How long it has run, as the Mac abbreviates it: "just started" under a minute, then "4 min" or "1 hr, 12 min". */
export function processRunTime(seconds: number): string {
  if (seconds < 60) return 'just started'
  const minutes = Math.floor(seconds / 60)
  const hours = Math.floor(minutes / 60)
  return hours === 0 ? `${minutes} min` : minutes % 60 === 0 ? `${hours} hr` : `${hours} hr, ${minutes % 60} min`
}
