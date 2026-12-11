/**
 * Port of UsualUI/Thread/ResultLine.swift and BotTalkLines.swift (`BotAskLine`, `BotAnswerLine`,
 * `BotMessageLine`): work Hermes finished on its own, and what this chat's Bot said to other Bots
 * and heard back. Nobody wrote these to you, so they're lines, not bubbles, with no message actions.
 */
import { CircleCheck, CircleStop, CircleX, CircleAlert, Clock, Eye, GitBranch, MessageSquare, Reply, Send, SendHorizontal, SquareTerminal } from 'lucide-react'
import { createContext, useContext } from 'react'
import { type BotAnswer, type BotAsk, botDisplayName, botNamed } from '@/model/chat/botTalk'
import { type HelperReport, type HelperTask, parseHelperReport, parseProcessReport, type ProcessReport } from '@/model/chat/resultReports'
import type { Contact } from '@/model/contact'
import { CardButton } from '@/features/thread/cards/Card'
import { duration } from '@/features/thread/activitySummary'
import { Caption, FoldedRow, ReportPeek } from '@/features/thread/FoldedLines'

/** The Bots on this gateway, to name the ones a message went to or came from, and to open a chat with one. */
export interface BotDirectory {
  contacts: Contact[]
  open: (contactId: string) => void
}

export const BotDirectoryContext = createContext<BotDirectory | null>(null)

const listFormat = new Intl.ListFormat(undefined, { type: 'conjunction' })

function useBotName(): (handle: string) => string {
  const directory = useContext(BotDirectoryContext)
  return (handle) => botDisplayName(directory?.contacts ?? [], handle)
}

/** Work Hermes finished on its own, as one line with the report a click away. A background process and helpers get their own line; anything else shows its text as it came. */
export function ResultLine({ title, detail }: { title: string; detail: string }) {
  const process = parseProcessReport(detail)
  if (process) return <ProcessResultLine report={process} />
  const helpers = parseHelperReport(detail)
  if (helpers) return <HelperResultLine report={helpers} />
  return (
    <FoldedRow icon={SquareTerminal} opens={detail !== ''} label={title}>
      {/* Routine output and other Bots' messages are written words, not terminal text. */}
      <ReportPeek text={detail} style="markdown" />
    </FoldedRow>
  )
}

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

const processIcons = { finished: CircleCheck, failed: CircleX, stopped: CircleStop, matched: Eye, running: SquareTerminal }

/** How a background command ended and what it was, with the command and its output behind it. Hermes's own title is the whole command, which for a shell loop filled the line with code. */
function ProcessResultLine({ report }: { report: ProcessReport }) {
  const command = report.command.split('\n')[0] ?? ''
  const title = [processOutcome(report), command].filter(Boolean).join(' · ')
  return (
    <FoldedRow icon={processIcons[report.outcome]} danger={report.outcome === 'failed'} label={title}>
      <Caption text="Command" />
      <ReportPeek text={report.command} style="code" />
      {report.output === '' ? (
        <Caption text="No output" />
      ) : (
        <>
          <Caption text={report.outcome === 'matched' ? 'Matched' : 'Output'} />
          <ReportPeek text={report.output} style="code" />
        </>
      )}
    </FoldedRow>
  )
}

/** What helpers sent back: how many and how long on the line, then each helper's goal and its report in Markdown. */
function HelperResultLine({ report }: { report: HelperReport }) {
  const failed = report.tasks.filter((task) => !task.succeeded).length
  const count = report.tasks.length
  const pieces = [count === 1 ? (failed > 0 ? 'A helper failed' : 'A helper finished') : `${count} helpers finished`]
  if (count > 1 && failed > 0) pieces.push(`${failed} failed`)
  if (report.seconds !== null && report.seconds >= 1) pieces.push(duration(report.seconds))
  const only = count === 1 ? report.tasks[0] : null
  return (
    <FoldedRow icon={failed > 0 ? CircleX : GitBranch} danger={failed > 0} label={pieces.join(' · ')}>
      {only ? (
        <>
          {only.goal && <Caption text={only.goal} />}
          <ReportPeek text={only.text} style="markdown" />
        </>
      ) : (
        report.tasks.map((task, index) => <HelperTaskRow key={index} task={task} />)
      )}
    </FoldedRow>
  )
}

function HelperTaskRow({ task }: { task: HelperTask }) {
  const calls = task.calls === null ? null : task.calls === 1 ? '1 call' : `${task.calls} calls`
  const time = task.seconds !== null && task.seconds >= 1 ? duration(task.seconds) : null
  const detail = [calls, time].filter(Boolean).join(' · ')
  return (
    <FoldedRow
      icon={task.succeeded ? CircleCheck : CircleX}
      danger={!task.succeeded}
      label={
        <span aria-description={task.succeeded ? 'Finished' : 'Failed'}>
          {task.goal || 'Helper'}
          {detail && <span className="ml-2 text-secondary-ink">{detail}</span>}
        </span>
      }
    >
      <ReportPeek text={task.text} style="markdown" />
    </FoldedRow>
  )
}

/** A message this chat's Bot sent other Bots: who to, and the message behind it. */
export function BotAskLine({ ask, waiting }: { ask: BotAsk; waiting: boolean }) {
  const name = useBotName()
  const names = listFormat.format(ask.to.map(name))
  let title: string
  if (ask.state === 'failed') title = `Couldn’t message ${names}`
  else if (!ask.wantsReply) title = `Told ${names}`
  else title = waiting ? `Asked ${names} · waiting` : `Asked ${names}`
  return (
    <FoldedRow icon={ask.state === 'failed' ? CircleX : ask.wantsReply ? Send : SendHorizontal} danger={ask.state === 'failed'} label={title}>
      {ask.error && <Caption text={ask.error} />}
      <ReportPeek text={ask.message} style="markdown" />
    </FoldedRow>
  )
}

/** What came back from the Bots this chat's Bot messaged. */
export function BotAnswerLine({ answers }: { answers: readonly BotAnswer[] }) {
  if (answers.length === 1) return <OneBotAnswer answer={answers[0]} />
  const failed = answers.filter((answer) => answer.outcome.kind !== 'answered').length
  const title = failed === 0 ? `${answers.length} Bots answered` : `${answers.length - failed} of ${answers.length} Bots answered`
  return (
    <FoldedRow icon={failed > 0 ? CircleX : Reply} label={title}>
      {answers.map((answer, index) => (
        <OneBotAnswer key={index} answer={answer} />
      ))}
    </FoldedRow>
  )
}

function OneBotAnswer({ answer }: { answer: BotAnswer }) {
  const directory = useContext(BotDirectoryContext)
  const name = useBotName()(answer.from)
  const outcome = answer.outcome
  switch (outcome.kind) {
    case 'answered':
      return (
        <FoldedRow icon={Reply} label={`${name} answered`}>
          <ReportPeek text={outcome.text} style="markdown" />
        </FoldedRow>
      )
    case 'silent':
      return <FoldedRow icon={CircleCheck} opens={false} label={`${name} finished without replying`} />
    case 'lost': {
      const contact = directory ? botNamed(directory.contacts, answer.from) : null
      return (
        <div className="flex flex-col gap-1.5">
          <FoldedRow icon={CircleAlert} opens={false} label={`${name} finished, but its reply didn’t come through`} />
          {contact && directory && (
            <CardButton className="h-7 w-fit px-3 text-[12.5px]" onClick={() => directory.open(contact.id)}>
              Open {contact.name}’s Chat
            </CardButton>
          )}
        </div>
      )
    }
    case 'pending':
      return (
        <FoldedRow icon={Clock} opens={outcome.reason !== ''} label={`${name} didn’t answer in time`}>
          <Caption text={outcome.reason} />
        </FoldedRow>
      )
    case 'failed':
      return (
        <FoldedRow icon={CircleX} danger opens={outcome.reason !== ''} label={`${name} couldn’t answer`}>
          <Caption text={outcome.reason} />
        </FoldedRow>
      )
  }
}

/** Another Bot's message on its own, outside the fold an exchange usually gets. */
export function BotMessageLine({ from, text }: { from: string; text: string }) {
  return (
    <FoldedRow icon={MessageSquare} opens={text !== ''} label={`Message from ${from}`}>
      <ReportPeek text={text} style="markdown" />
    </FoldedRow>
  )
}
