/**
 * Port of UsualUI/Thread/AnsweredApprovalsLine.swift, PluginCardLine.swift and ReplyTimeLine.swift
 * (`ReplyTimeLine`; `ReplyElapsed` is FoldedLines.tsx's `useReplyElapsed`): quiet lines in a conversation.
 */
import { Clock, Puzzle, ShieldCheck, ShieldX } from 'lucide-react'
import { type AnsweredApproval, answeredSummary, answerWords, subjectLabel } from '@/model/chat/answeredApproval'
import { pluginName } from '@/model/chat/pluginCard'
import { type ReplyStep, type ReplyTime, replyTimeLine, spokenReplyTimeLine, spokenSeconds, stepTime } from '@/model/chat/replyTime'
import { cn } from '@/lib/utils'
import { verb } from '@/features/thread/activitySummary'
import { FoldedRow } from '@/features/thread/FoldedLines'

/**
 * The approvals you answered in a turn, folded into one quiet line ("Allowed 3 commands · Denied 1")
 * that opens to show each with its answer. The cards go once answered; this keeps what you decided.
 */
export function AnsweredApprovalsLine({ answers }: { answers: readonly AnsweredApproval[] }) {
  // A shield, crossed out when every answer was no.
  const denied = answers.every((answer) => answer.choice === 'deny')
  return (
    <FoldedRow icon={denied ? ShieldX : ShieldCheck} label={answeredSummary(answers)}>
      {answers.map((answer, index) => {
        const label = subjectLabel(answer)
        return (
          <div key={index} role="listitem" className="flex items-baseline gap-3 text-[12.5px]">
            <span className={cn('w-[118px] shrink-0 truncate', answer.choice === 'deny' ? 'text-danger' : 'text-secondary-ink')}>{answerWords(answer)}</span>
            <span className="flex min-w-0 flex-1 flex-col gap-px">
              {answer.asker && <span className="truncate text-secondary-ink">{answer.asker}</span>}
              {label && <span className="truncate text-secondary-ink">{label}</span>}
              <span className="line-clamp-2 font-mono break-all text-ink">{answer.command}</span>
            </span>
          </div>
        )
      })}
    </FoldedRow>
  )
}

/**
 * A card a plugin posted into the chat, as a quiet card with the plugin's name on it. Nobody wrote it,
 * so it isn't a bubble and has no message actions. Its words show as plain text, not Markdown: a
 * plugin wrote them, and a card has nothing to tap.
 */
export function PluginCardLine({ plugin, text }: { plugin: string; text: string }) {
  const name = pluginName(plugin)
  return (
    <div aria-label={`Card from ${name}: ${text}`} className="bot-side flex w-full max-w-(--bubble-max) flex-col gap-1.5 rounded-[14px] border border-border bg-bubble/50 p-3">
      <span aria-hidden="true" className="flex items-center gap-1.5 text-[12.5px] font-medium text-secondary-ink">
        <Puzzle className="size-3.5 shrink-0" />
        <span className="truncate">From {name}</span>
      </span>
      <p aria-hidden="true" className="text-[14px] whitespace-pre-wrap text-ink select-text">
        {text}
      </p>
    </div>
  )
}

/** Under a finished reply: how many steps it took and how long, folded. Opened, each step with its own time. */
export function ReplyTimeLine({ time }: { time: ReplyTime }) {
  return (
    <FoldedRow icon={Clock} opens={time.steps.length > 0} label={replyTimeLine(time)} spoken={spokenReplyTimeLine(time)}>
      {time.steps.map((step) => (
        <ReplyStepRow key={step.id} step={step} />
      ))}
    </FoldedRow>
  )
}

function ReplyStepRow({ step }: { step: ReplyStep }) {
  const time = stepTime(step)
  const subject = step.tool ? step.tool.context || step.tool.name : 'Thinking'
  return (
    <div role="listitem" className="flex items-baseline gap-3 font-mono text-[12.5px]">
      <span className="w-[52px] shrink-0 truncate text-secondary-ink">{step.tool ? verb(step.tool.name) : 'think'}</span>
      <span className="line-clamp-2 min-w-0 flex-1 break-all text-ink">{subject}</span>
      {step.failed ? (
        <span className="shrink-0 text-danger">failed</span>
      ) : (
        time && (
          <span className="shrink-0 text-secondary-ink tabular-nums" aria-label={step.seconds === null ? time : spokenSeconds(step.seconds)}>
            {time}
          </span>
        )
      )}
    </div>
  )
}
