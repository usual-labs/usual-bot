/** Quiet lines in a conversation. */
import { Clock, Puzzle } from 'lucide-react'
import { pluginName } from '@/model/chat/pluginCard'
import { type ReplyStep, type ReplyTime, replyTimeLine, spokenReplyTimeLine, spokenSeconds, stepTime } from '@/model/chat/replyTime'
import { stepGroups, verb } from '@/features/thread/activitySummary'
import { FoldedRow } from '@/features/thread/FoldedLines'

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

/** Under a reply that did some work and took a while: how long, and what started it when no one wrote. Opened, what it did by kind; each kind opens onto its steps. */
export function ReplyTimeLine({ time, afterWork }: { time: ReplyTime; afterWork: boolean }) {
  return (
    <FoldedRow icon={Clock} label={replyTimeLine(time, afterWork)} spoken={spokenReplyTimeLine(time, afterWork)}>
      {stepGroups(time.steps).map((group) => (
        <FoldedRow
          key={group.id}
          label={
            <>
              {group.words}
              {group.failed > 0 && <span className="text-danger"> · {group.failed} failed</span>}
            </>
          }
        >
          {group.steps.map((step) => (
            <ReplyStepRow key={step.id} step={step} />
          ))}
        </FoldedRow>
      ))}
    </FoldedRow>
  )
}

function ReplyStepRow({ step }: { step: ReplyStep }) {
  const time = stepTime(step)
  if (!step.tool) return null
  return (
    <div role="listitem" className="flex items-baseline gap-3 font-mono text-[12.5px]">
      <span className="w-[52px] shrink-0 truncate text-secondary-ink">{verb(step.tool.name)}</span>
      <span className="line-clamp-2 min-w-0 flex-1 break-all text-ink">{step.tool.context || step.tool.name}</span>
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
