/**
 * At the end of a chat instead of above its message box (Settings › Labs): a goal that isn't going any more,
 * a side question, the Bot asking you to its computer, and a Stop that didn't work.
 */
import { CircleAlert, CircleCheck, CirclePause, CircleStop } from 'lucide-react'
import type { ReactNode } from 'react'
import type { ComposerAccessoryProps } from '@/features/composer/accessories'
import { ComputerAskCard } from '@/features/thread/ChatCardBars'
import { goalTitle } from '@/features/thread/goalWording'
import { GoalButton, SideQuestionCard } from '@/features/thread/SideCards'
import type { ChatEnd } from '@/features/thread/useChatEnd'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { EndedGoal } from '@/model/chat/chatPlaces'

const goalIcons = { stopped: CircleStop, notRunning: CirclePause, done: CircleCheck }

export function EndNotes({ end, ...props }: ComposerAccessoryProps & { end: ChatEnd }) {
  const { thread } = props
  return (
    <div data-slot="chat-end" className="flex flex-col gap-3">
      {end.goal && <GoalLine thread={thread} ended={end.goal} />}
      {thread.sideQuestions.map((question) => (
        <SideQuestionCard key={question.id} question={question} isInChat onDismiss={() => thread.dismissSideQuestion(question.id)} />
      ))}
      {end.asks && (
        <div data-waiting-cards="">
          <ComputerAskCard {...props} isInChat />
        </div>
      )}
      {thread.stopFailure !== null && (
        <Line icon={<CircleAlert className="size-3.5" />} words={`Couldn’t stop the reply: ${thread.stopFailure}`}>
          <button
            type="button"
            disabled={!thread.canSend}
            onClick={() => thread.stop()}
            aria-label="Retry Stop"
            className="shrink-0 rounded-md px-1.5 py-1 text-[13px] font-medium text-ink outline-none hover-fill focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50"
          >
            Retry
          </button>
        </Line>
      )}
    </div>
  )
}

function GoalLine({ thread, ended: { goal, phase, why } }: { thread: ChatThread; ended: EndedGoal }) {
  const Icon = goalIcons[phase]
  return (
    <Line icon={<Icon className={phase === 'done' ? 'size-3.5 text-online' : 'size-3.5'} />} words={`${goalTitle(phase)}: ${goal.text}`} more={why}>
      {phase !== 'done' && (
        <>
          <GoalButton thread={thread} action="carryOn" />
          <GoalButton thread={thread} action="clear" />
        </>
      )}
    </Line>
  )
}

function Line({ icon, words, more, children }: { icon: ReactNode; words: string; more?: string | null; children?: ReactNode }) {
  return (
    <div role="status" className="flex flex-wrap items-center justify-center gap-x-1.5 text-[13px] text-secondary-ink">
      <span aria-hidden="true" className="shrink-0">
        {icon}
      </span>
      <span className="line-clamp-2 min-w-0" title={words}>
        {words}
      </span>
      {children}
      {more && <span className="w-full text-center text-[12.5px]">{more}</span>}
    </div>
  )
}
