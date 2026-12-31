/**
 * Work Hermes finished on its own, what this chat's Bot said to other Bots and heard back, and what an
 * artifact's page sent it. Nobody wrote these to you, so they're lines, not bubbles, with no message actions.
 */
import { CircleCheck, CircleX, CircleAlert, Clock, MessageSquare, MousePointerClick, Reply, Send, SendHorizontal, SquareTerminal } from 'lucide-react'
import { createContext, useContext } from 'react'
import { promptWords } from '@/model/artifacts/words'
import { type BotAnswer, type BotAsk, botDisplayName, botNamed } from '@/model/chat/botTalk'
import { parseProcessReport, plainProcessFailure } from '@/model/chat/resultReports'
import type { Contact } from '@/model/contact'
import { CardButton } from '@/features/thread/cards/Card'
import { Caption, FoldedRow, NoticeLine, ReportPeek } from '@/features/thread/FoldedLines'
import { answersTitle, answerTitle, askTitle } from '@/features/thread/lineWords'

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

/** Work Hermes finished on its own, as one line with the report a click away. A failed background command says only that; anything else shows its text as it came. */
export function ResultLine({ title, detail }: { title: string; detail: string }) {
  // Of the notices about a background command, only a failure no reply followed gets here (`unansweredFailures`).
  if (parseProcessReport(detail)) return <NoticeLine text={plainProcessFailure} />
  return (
    <FoldedRow icon={SquareTerminal} opens={detail !== ''} label={title}>
      {/* Routine output and other Bots' messages are written words, not terminal text. */}
      <ReportPeek text={detail} style="markdown" />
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

/** What an artifact's page sent the Bot when you pressed something in it. Its words stay plain: a page wrote them, so no link or picture in them shows. */
export function PagePromptLine({ name, text }: { name: string; text: string }) {
  return (
    <FoldedRow icon={MousePointerClick} label={promptWords.line(name, text)} openLabel={promptWords.from(name)}>
      <p className="text-[13px] wrap-anywhere whitespace-pre-wrap text-ink select-text">{text}</p>
    </FoldedRow>
  )
}

/** Another Bot's message on its own, outside the fold an exchange usually gets. */
export function BotMessageLine({ from, text }: { from: string; text: string }) {
  return (
    <FoldedRow icon={MessageSquare} opens={text !== ''} label={`Message from ${from}`}>
      <ReportPeek text={text} style="markdown" />
    </FoldedRow>
  )
}
