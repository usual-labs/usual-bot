/**
 * Port of HermesKit/Chat/ResultReports.swift.
 *
 * Hermes's notices about work it finished on its own, read into what a chat shows: a background
 * process's report, and what helpers sent back. Machine-written but not structured, so read with
 * regular expressions; a notice in another shape is shown as it came.
 */

export type ProcessOutcome = 'finished' | 'failed' | 'stopped' | 'matched' | 'running'

export interface ProcessReport {
  outcome: ProcessOutcome
  exitCode: number | null
  command: string
  output: string
}

/**
 * What happened, without the command: the chat's line puts the command after it, and the chat list
 * shows it alone. The list has no exit code, so its words are these.
 */
const outcomeTitles: Record<ProcessOutcome, string> = {
  finished: 'Background command finished',
  failed: 'Background command failed',
  stopped: 'Background command stopped',
  matched: 'Background command printed what it watches for',
  running: 'Background command still running'
}

/** Every wording `processOutcomeTitle` has without an exit code, for telling a list preview of one apart. */
export const processOutcomeTitles: readonly string[] = Object.values(outcomeTitles)

export function processOutcomeTitle(outcome: ProcessOutcome, exitCode: number | null = null): string {
  return outcome === 'failed' && exitCode !== null ? `${outcomeTitles.failed} with exit code ${exitCode}` : outcomeTitles[outcome]
}

/** The Simple view's line for a failed one, which names no command. */
export const plainProcessFailure = 'A background task failed'

const outputLabels = new Set(['Output:', 'Matched output:', 'Output since last heartbeat:'])

/** `text`: the notice without its `[IMPORTANT: …]` brackets, its first line saying how it ended. */
export function parseProcessReport(text: string): ProcessReport | null {
  // Before splitting the text: a chat asks this of every result row.
  if (!text.startsWith('Background process ')) return null
  const lines = text.split('\n')
  const head = lines[0]
  const commandLine = lines.findIndex((line) => line.startsWith('Command: '))
  if (commandLine < 0) return null
  const outputOffset = lines.slice(commandLine).findIndex((line) => outputLabels.has(line))
  if (outputOffset < 0) return null
  const outputLine = commandLine + outputOffset
  const command = [lines[commandLine].slice('Command: '.length), ...lines.slice(commandLine + 1, outputLine)].join('\n').trim()
  const output = lines.slice(outputLine + 1).join('\n').trim()
  const exitCode = exitCodeIn(head)
  // A whole first line always says how it ended; without an exit code, as failed.
  return { outcome: outcomeOf(head, exitCode) ?? 'failed', exitCode, command, output }
}

/**
 * How it ended, from a first line that may be cut anywhere, as the gateway's chat list preview is (at
 * 80 characters, the process id taking half): `null` when what's left doesn't say. `text` starts at
 * `Background process `, with or without Hermes's `[IMPORTANT: ` or `[`. Hermes writes `completed
 * normally`, `exited`, `terminated by …`, `marked lost …`, then the exit code (`_completion_status`),
 * or `matched watch pattern` or `heartbeat #` instead.
 */
export function outcomeOfFirstLine(text: string): ProcessOutcome | null {
  // The gateway's preview has its lines joined by spaces: there the head runs into `Command:`.
  const line = text.split(/\r?\n/, 1)[0]
  const command = line.indexOf(' Command: ')
  const head = command < 0 ? line : line.slice(0, command)
  return outcomeOf(head, exitCodeIn(head))
}

function outcomeOf(head: string, exitCode: number | null): ProcessOutcome | null {
  if (head.includes(' matched watch pattern')) return 'matched'
  if (head.includes(' heartbeat #')) return 'running'
  if (head.includes(' terminated by ')) return 'stopped'
  if (exitCode !== null) return exitCode === 0 ? 'finished' : 'failed'
  // The exit code was cut off.
  if (head.includes(' completed normally')) return 'finished'
  if (head.includes(' exited') || head.includes(' marked lost')) return 'failed'
  return null
}

function exitCodeIn(head: string): number | null {
  const code = first(/\(exit code (-?\d+)/, head)
  return code === null ? null : Number.parseInt(code, 10)
}

export interface HelperTask {
  goal: string
  succeeded: boolean
  calls: number | null
  seconds: number | null
  /** The helper's own words, Markdown. */
  text: string
}

/**
 * What helpers sent back, read from Hermes's notice (`_format_batch_delegation` and
 * `_format_async_delegation`): one task for each helper, with its own report.
 */
export interface HelperReport {
  tasks: HelperTask[]
  /** The whole batch, start to finish. */
  seconds: number | null
  model: string | null
}

/** `text`: the notice without its first line, `[ASYNC DELEGATION … COMPLETE — <id>]`. `null` when it isn't in that shape. */
export function parseHelperReport(text: string): HelperReport | null {
  // Both shapes need a `--- ` line: a task's header, or `--- RESULT ---`.
  if (!text.includes('--- ')) return null
  const known = helperReports.get(text)
  if (known !== undefined) return known
  const report = readHelperReport(text)
  if (helperReports.size >= 512) helperReports.clear()
  helperReports.set(text, report)
  return report
}

/** Each notice's text read once: a row's body asks on every redraw, a streamed word included. */
const helperReports = new Map<string, HelperReport | null>()

function readHelperReport(text: string): HelperReport | null {
  const model = first(/^Role: .*Model: (\S+)/m, text)
  return batch(text, model) ?? single(text, model)
}

/** `--- ✓ TASK 1/4: <goal>  (status=completed, api_calls=16, 167.53s) ---`, then that task's report. */
const taskHeader = /^--- (✓|✗|⚠) TASK \d+\/\d+(?:: (.*?))? {2}\(status=([^,)]+)(.*)\) ---$/

function batch(text: string, model: string | null): HelperReport | null {
  const tasks: HelperTask[] = []
  let current: Omit<HelperTask, 'text'> | null = null
  let body: string[] = []
  const finish = () => {
    if (current) tasks.push({ ...current, text: body.join('\n').trim() })
  }
  for (const line of text.split('\n')) {
    const header = line.startsWith('--- ') ? taskHeader.exec(line) : null
    if (header) {
      finish()
      const rest = header[4] ?? ''
      const calls = first(/api_calls=(\d+)/, rest)
      const seconds = first(/, ([\d.]+)s/, rest)
      current = {
        goal: header[2] ?? '',
        succeeded: header[1] === '✓',
        calls: calls === null ? null : Number.parseInt(calls, 10),
        seconds: seconds === null ? null : Number.parseFloat(seconds)
      }
      body = []
    } else if (current) {
      body.push(line)
    }
  }
  finish()
  if (tasks.length === 0) return null
  const total = first(/Total duration: ([\d.]+)s/, text)
  return { tasks, seconds: total === null ? null : Number.parseFloat(total), model }
}

function single(text: string, model: string | null): HelperReport | null {
  const marker = '\n--- RESULT ---\n'
  const result = text.indexOf(marker)
  const status = first(/^Status: (\S+)/m, text)
  if (result < 0 || status === null) return null
  const head = text.slice(0, result)
  const seconds = first(/^Status: .*Duration: ([\d.]+)s/m, head)
  const calls = first(/^Status: .*API calls: (\d+)/m, head)
  const task: HelperTask = {
    goal: first(/^Original goal: (.*)$/m, head) ?? '',
    succeeded: status === 'completed',
    calls: calls === null ? null : Number.parseInt(calls, 10),
    seconds: seconds === null ? null : Number.parseFloat(seconds),
    text: text.slice(result + marker.length).trim()
  }
  return { tasks: [task], seconds: task.seconds, model }
}

/** The first capture group of the first match. */
function first(pattern: RegExp, text: string): string | null {
  return pattern.exec(text)?.[1] ?? null
}
