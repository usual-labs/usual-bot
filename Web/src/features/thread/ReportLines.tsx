/**
 * Port of UsualUI/Thread/ResultLine.swift and BotTalkLines.swift (`BotAskLine`, `BotAnswerLine`,
 * `BotMessageLine`): work Hermes finished on its own, and what this chat's Bot said to other Bots
 * and heard back. Nobody wrote these to you, so they're lines, not bubbles, with no message actions.
 */
import { CircleCheck, CircleStop, CircleX, CircleAlert, Clock, Eye, GitBranch, MessageSquare, Reply, Send, SendHorizontal, SquareTerminal } from 'lucide-react'
import { createContext, useContext } from 'react'
import { type BotAnswer, type BotAsk, botDisplayName, botNamed } from '@/model/chat/botTalk'
import { type HelperReport, type HelperTask, parseHelperReport, parseProcessReport, plainProcessFailure, type ProcessReport } from '@/model/chat/resultReports'
import type { Contact } from '@/model/contact'
import { CardButton } from '@/features/thread/cards/Card'
import { duration } from '@/features/thread/activitySummary'
import { useChatPreferences } from '@/features/settings/chatPreferences'
import { Caption, FoldedRow, NoticeLine, ReportPeek } from '@/features/thread/FoldedLines'
import { answersTitle, answerTitle, askTitle, helperTitle, processTitle } from '@/features/thread/lineWords'

/** The Bots on this gateway, to name the ones a message went to or came from, and to open a chat with one. */
export interface BotDirectory {
  contacts: Contact[]
  open: (contactId: string) => void
}

export const BotDirectoryContext = createContext<BotDirectory | null>(null)

function useBotName(): (handle: string) => string {
  const directory = useContext(BotDirectoryContext)
  return (handle) => botDisplayName(directory?.contacts ?? [], handle)
}

/** Work Hermes finished on its own, as one line with the report a click away. A background process and helpers get their own line; anything else shows its text as it came. */
export function ResultLine({ title, detail }: { title: string; detail: string }) {
  const { advancedView } = useChatPreferences()
  const process = parseProcessReport(detail)
  // The Simple view shows only a failure no reply followed (`unansweredFailures`).
  if (process?.outcome === 'failed' && !advancedView) return <NoticeLine text={plainProcessFailure} />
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

const processIcons = { finished: CircleCheck, failed: CircleX, stopped: CircleStop, matched: Eye, running: SquareTerminal }

/** How a background command ended and what it was, with the command and its output behind it. */
function ProcessResultLine({ report }: { report: ProcessReport }) {
  return (
    <FoldedRow icon={processIcons[report.outcome]} danger={report.outcome === 'failed'} label={processTitle(report)}>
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
  const only = count === 1 ? report.tasks[0] : null
  return (
    <FoldedRow icon={failed > 0 ? CircleX : GitBranch} danger={failed > 0} label={helperTitle(report)}>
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
  return (
    <FoldedRow icon={ask.state === 'failed' ? CircleX : ask.wantsReply ? Send : SendHorizontal} danger={ask.state === 'failed'} label={askTitle(ask, name, waiting)}>
      {ask.error && <Caption text={ask.error} />}
      <ReportPeek text={ask.message} style="markdown" />
    </FoldedRow>
  )
}

/** What came back from the Bots this chat's Bot messaged. */
export function BotAnswerLine({ answers }: { answers: readonly BotAnswer[] }) {
  if (answers.length === 1) return <OneBotAnswer answer={answers[0]} />
  const failed = answers.filter((answer) => answer.outcome.kind !== 'answered').length
  return (
    <FoldedRow icon={failed > 0 ? CircleX : Reply} label={answersTitle(answers)}>
      {answers.map((answer, index) => (
        <OneBotAnswer key={index} answer={answer} />
      ))}
    </FoldedRow>
  )
}

function OneBotAnswer({ answer }: { answer: BotAnswer }) {
  const directory = useContext(BotDirectoryContext)
  const title = answerTitle(answer, useBotName()(answer.from))
  const outcome = answer.outcome
  switch (outcome.kind) {
    case 'answered':
      return (
        <FoldedRow icon={Reply} label={title}>
          <ReportPeek text={outcome.text} style="markdown" />
        </FoldedRow>
      )
    case 'silent':
      return <FoldedRow icon={CircleCheck} opens={false} label={title} />
    case 'lost': {
      const contact = directory ? botNamed(directory.contacts, answer.from) : null
      return (
        <div className="flex flex-col gap-1.5">
          <FoldedRow icon={CircleAlert} opens={false} label={title} />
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
        <FoldedRow icon={Clock} opens={outcome.reason !== ''} label={title}>
          <Caption text={outcome.reason} />
        </FoldedRow>
      )
    case 'failed':
      return (
        <FoldedRow icon={CircleX} danger opens={outcome.reason !== ''} label={title}>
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
