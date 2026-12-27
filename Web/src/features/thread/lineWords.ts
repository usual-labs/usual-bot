/**
 * What the one-line reports in a chat say (`ReportLines.tsx`), apart from how they're drawn: the
 * iPhone trial (`Mobile/`) says the same.
 */
import type { BotAnswer, BotAsk } from '@/model/chat/botTalk'
import type { Helper } from '@/model/chat/liveActivity'
import type { HelperReport, ProcessReport } from '@/model/chat/resultReports'
import { doing, duration } from '@/features/thread/activitySummary'

const listFormat = new Intl.ListFormat(undefined, { type: 'conjunction' })

function processOutcome(report: ProcessReport): string {
  switch (report.outcome) {
    case 'finished':
      return 'Background command finished'
    case 'failed':
      return report.exitCode !== null ? `Background command failed with exit code ${report.exitCode}` : 'Background command failed'
    case 'stopped':
      return 'Background command stopped'
    case 'matched':
      return 'Background command printed what it watches for'
    case 'running':
      return 'Background command still running'
  }
}

/** How a background command ended and what it was. Hermes's own title is the whole command, which for a shell loop filled the line with code. */
export function processTitle(report: ProcessReport): string {
  return [processOutcome(report), report.command.split('\n')[0] ?? ''].filter(Boolean).join(' · ')
}

/** How many helpers, and how long. */
export function helperTitle(report: HelperReport): string {
  const failed = report.tasks.filter((task) => !task.succeeded).length
  const count = report.tasks.length
  const pieces = [count === 1 ? (failed > 0 ? 'A helper failed' : 'A helper finished') : `${count} helpers finished`]
  if (count > 1 && failed > 0) pieces.push(`${failed} failed`)
  if (report.seconds !== null && report.seconds >= 1) pieces.push(duration(report.seconds))
  return pieces.join(' · ')
}

export function askTitle(ask: BotAsk, name: (handle: string) => string, waiting: boolean): string {
  const names = listFormat.format(ask.to.map(name))
  if (ask.state === 'failed') return `Couldn’t message ${names}`
  if (!ask.wantsReply) return `Told ${names}`
  return waiting ? `Asked ${names} · waiting` : `Asked ${names}`
}

export function answerTitle(answer: BotAnswer, name: string): string {
  switch (answer.outcome.kind) {
    case 'answered':
      return `${name} answered`
    case 'silent':
      return `${name} finished without replying`
    case 'lost':
      return `${name} finished, but its reply didn’t come through`
    case 'pending':
      return `${name} didn’t answer in time`
    case 'failed':
      return `${name} couldn’t answer`
  }
}

/** Several Bots' answers together. */
export function answersTitle(answers: readonly BotAnswer[]): string {
  const failed = answers.filter((answer) => answer.outcome.kind !== 'answered').length
  return failed === 0 ? `${answers.length} Bots answered` : `${answers.length - failed} of ${answers.length} Bots answered`
}

export const helperState: Record<Helper['status'], string> = { running: 'Working', done: 'Finished', failed: 'Failed', stopped: 'Stopped' }

/** What it's doing now, from the tool it used last. */
export function helperStep(helper: Helper): string | null {
  return helper.tool ? [doing(helper.tool), helper.detail].filter(Boolean).join(' · ') : null
}

/** A turn's helpers in one line. */
export function helpersLine(helpers: readonly Helper[]): string {
  const running = helpers.filter((helper) => helper.status === 'running')
  const failed = helpers.filter((helper) => helper.status === 'failed').length
  const ended = helpers.length - running.length - failed
  let line = running.length === 0 ? (helpers.length === 1 ? '1 helper finished' : `${helpers.length} helpers finished`) : running.length === 1 ? '1 helper working' : `${running.length} helpers working`
  if (running.length > 0 && ended > 0) line += ` · ${ended} finished`
  if (failed > 0) line += ` · ${failed} failed`
  const tool = running[running.length - 1]?.tool
  if (tool) line += ` · ${doing(tool)}`
  return line
}

const peekLines = 8
/** Helpers write paragraphs on one line each, so lines alone don't keep the peek short. */
const peekCharacters = 700

/** The start of `text` the peek shows, or `text` itself when it's short enough to show whole. Cut at a line, or at a word when the first line alone runs long. */
export function peekOf(text: string): string {
  const lines = text.split('\n')
  if (!(lines.length > peekLines + 2 || [...text].length > peekCharacters + 200)) return text
  const kept: string[] = []
  let characters = 0
  for (const line of lines.slice(0, peekLines)) {
    if (kept.length > 0 && characters + line.length > peekCharacters) break
    kept.push(line)
    characters += line.length + 1
  }
  let peek = kept.join('\n')
  if (peek.length > peekCharacters) {
    const cut = peek.slice(0, peekCharacters)
    const space = cut.lastIndexOf(' ')
    peek = (space > 0 ? cut.slice(0, space) : cut) + '…'
  }
  return peek
}
