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

const outputLabels = new Set(['Output:', 'Matched output:', 'Output since last heartbeat:'])

/** `text`: the notice without its `[IMPORTANT: …]` brackets, its first line saying how it ended. */
export function parseProcessReport(text: string): ProcessReport | null {
  const lines = text.split('\n')
  const head = lines[0]
  if (head === undefined || !head.startsWith('Background process ')) return null
  const commandLine = lines.findIndex((line) => line.startsWith('Command: '))
  if (commandLine < 0) return null
  const outputOffset = lines.slice(commandLine).findIndex((line) => outputLabels.has(line))
  if (outputOffset < 0) return null
  const outputLine = commandLine + outputOffset
  const command = [lines[commandLine].slice('Command: '.length), ...lines.slice(commandLine + 1, outputLine)].join('\n').trim()
  const output = lines.slice(outputLine + 1).join('\n').trim()
  const code = first(/\(exit code (-?\d+)/, head)
  const exitCode = code === null ? null : Number.parseInt(code, 10)
  let outcome: ProcessOutcome
  if (head.includes(' matched watch pattern')) outcome = 'matched'
  else if (head.includes(' heartbeat #')) outcome = 'running'
  else if (head.includes(' terminated by ')) outcome = 'stopped'
  else if (exitCode === 0) outcome = 'finished'
  else outcome = 'failed'
  return { outcome, exitCode, command, output }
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
    const header = taskHeader.exec(line)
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
