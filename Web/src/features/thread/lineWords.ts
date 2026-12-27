/**
 * What the one-line reports in a chat say (`ReportLines.tsx`), apart from how they're drawn: the
 * iPhone trial (`Mobile/`) says the same.
 */
import type { BotAnswer, BotAsk } from '@/model/chat/botTalk'
import { type HelperReport, type ProcessReport, processOutcomeTitle } from '@/model/chat/resultReports'
import { duration } from '@/features/thread/activitySummary'

const listFormat = new Intl.ListFormat(undefined, { type: 'conjunction' })

/** How a background command ended and what it was. Hermes's own title is the whole command, which for a shell loop filled the line with code. */
export function processTitle(report: ProcessReport): string {
  return [processOutcomeTitle(report.outcome, report.exitCode), report.command.split('\n')[0] ?? ''].filter(Boolean).join(' · ')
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
