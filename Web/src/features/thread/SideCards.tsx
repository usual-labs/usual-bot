/**
 * What sits above the message box, over the conversation's end. A side question (`/btw`) and its answer,
 * the background tasks (`/bg`) still running, and the chat's goal.
 */
import { ChevronUp, CircleCheck, CirclePause, CircleStop, Hourglass, LoaderCircle, X } from 'lucide-react'
import { useState } from 'react'
import { IconButton } from '@/components/IconButton'
import { registerAboveComposer } from '@/features/composer/accessories'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { Goal, GoalPhase } from '@/model/chat/goal'
import type { BackgroundTask, SideQuestion } from '@/model/chat/queuedMessage'
import { useModel } from '@/model/observable'
import { cn } from '@/lib/utils'
import { type GoalAction, goalActionHint, goalActionLabel, goalActionSpoken, goalActions, goalDetails, goalSideNote, goalSpoken, goalTitle, mainGoalAction } from '@/features/thread/goalWording'
import { MessageMarkdown } from '@/features/thread/MessageText'

/** As the other bars over the message box: outlined, or on a white page only their shadow shows. */
const glass = 'border border-border bg-floating shadow-float'

/** A side question and its answer: the Bot keeps working and the answer stays out of the conversation. ✕ dismisses it. */
export function SideQuestionCard({ question, isInChat = false, onDismiss }: { question: SideQuestion; /** Outlined, as it stays out of the conversation. */ isInChat?: boolean; onDismiss: () => void }) {
  return (
    <section aria-label="Side question" className={cn('flex flex-col gap-2 rounded-[18px] px-4 py-3', isInChat ? 'bot-side border-[1.5px] border-dashed border-secondary-ink/60 phone:max-w-(--bubble-max)' : glass)}>
      <div className="flex items-baseline gap-2">
        <span className="shrink-0 text-[12px] font-medium text-secondary-ink">Side question</span>
        <span className="min-w-0 flex-1 truncate text-[13px] text-ink">{question.question}</span>
        <IconButton label="Dismiss" icon={X} look="plain" size={22} className="self-center" onClick={onDismiss} />
      </div>
      {question.answer.kind === 'waiting' && (
        <p role="status" className="flex items-center gap-2 text-[13px] text-secondary-ink">
          <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" />
          Thinking on the side…
        </p>
      )}
      {question.answer.kind === 'answered' && (
        <div className={cn(!isInChat && 'thin-scroll max-h-56 overflow-y-auto')}>
          <MessageMarkdown text={question.answer.text} />
        </div>
      )}
      {question.answer.kind === 'failed' && <p className="text-[13px] text-danger">Couldn’t answer: {question.answer.reason}</p>}
    </section>
  )
}

/** The background tasks still running, as one bar: the task when there's one, a count and their names when there are more. Each answer joins the chat. */
export function BackgroundTasksBar({ tasks }: { tasks: readonly BackgroundTask[] }) {
  const names = tasks.map((task) => task.task)
  const summary = names.length > 1 ? `${names.length} tasks running in background: ${names.join(' · ')}` : `Running in background: ${names[0] ?? ''}`
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <div role="status" aria-label={summary} tabIndex={0} className={cn('flex min-h-[34px] items-center gap-2 rounded-full px-4 text-[13px] text-ink outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50', glass)}>
          <LoaderCircle className="size-3.5 shrink-0 animate-spin text-secondary-ink" aria-hidden="true" />
          <span className="min-w-0 truncate">{summary}</span>
        </div>
      </TooltipTrigger>
      <TooltipContent className="whitespace-pre-line">{names.join('\n')}</TooltipContent>
    </Tooltip>
  )
}

/**
 * The chat's goal: one line saying how it stands, with the one thing to do about it, and the rest
 * on a click. Its Stop is "Stop Goal", never "Stop": the message box's own Stop ends one reply,
 * and the goal carries on after it.
 */
export function GoalBar({ thread, goal, phase, agentName, opened = false }: { thread: ChatThread; goal: Goal; phase: GoalPhase; agentName: string; /** Starts opened. */ opened?: boolean }) {
  useModel(thread)
  const [open, setOpen] = useState(opened)
  const offline = !thread.isAttached
  const note = goalSideNote(goal, phase, offline)
  return (
    <section aria-label="Goal" className={cn('flex flex-col rounded-[18px] pr-2 pl-3.5', open && 'pb-2.5', glass)}>
      <div className="row-fill -mr-2 -ml-3.5 flex min-h-[32px] items-center gap-1.5 rounded-[17px] pr-2 pl-3.5">
        <button
          type="button"
          data-row-button=""
          aria-expanded={open}
          aria-label={goalSpoken(goal, phase, offline)}
          aria-description="Shows or hides the details"
          onClick={() => setOpen(!open)}
          className="flex min-w-0 flex-1 items-center gap-2 rounded-md text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          <span aria-hidden="true" className="flex w-4 shrink-0 justify-center">
            <GoalMark phase={phase} />
          </span>
          <span className="shrink-0 text-[13px] font-medium text-ink">{goalTitle(phase)}</span>
          {/* Open, the details below say both in full. */}
          {!open && <span className="min-w-0 flex-1 truncate text-[13px] text-secondary-ink">{goal.text}</span>}
          {open && <span className="flex-1" />}
          {!open && note && <span className="shrink-0 text-[12px] text-secondary-ink tabular-nums max-[480px]:hidden">{note}</span>}
          <ChevronUp aria-hidden="true" className={cn('size-3 shrink-0 text-secondary-ink transition-transform', open && 'rotate-180')} />
        </button>
        {!open && <GoalButton thread={thread} action={mainGoalAction(phase)} />}
      </div>
      {open && (
        <div className="flex flex-col gap-2 pr-2 pb-0.5">
          <p className="text-[13px] text-ink select-text">{goal.text}</p>
          {goalDetails(goal, phase, agentName, offline).map((line) => (
            <p key={line} className="text-[12px] text-secondary-ink">
              {line}
            </p>
          ))}
          <div className="flex gap-3.5">
            {goalActions(phase).map((action) => (
              <GoalButton key={action} thread={thread} action={action} />
            ))}
          </div>
        </div>
      )}
    </section>
  )
}

function GoalMark({ phase }: { phase: GoalPhase }) {
  switch (phase) {
    case 'working':
      return <LoaderCircle className="size-3.5 animate-spin text-secondary-ink" />
    case 'waiting':
      return <Hourglass className="size-3.5 text-secondary-ink" />
    case 'notRunning':
      return <CirclePause className="size-3.5 text-secondary-ink" />
    case 'stopped':
      return <CircleStop className="size-3.5 text-secondary-ink" />
    case 'done':
      return <CircleCheck className="size-3.5 text-online" />
  }
}

export function GoalButton({ thread, action }: { thread: ChatThread; action: GoalAction }) {
  // Continue starts a reply, so it waits for the one that's running.
  const ready = thread.canChangeGoal && (action !== 'carryOn' || !thread.state.isRunning)
  const run = () => {
    if (action === 'stop') thread.stopGoal()
    else if (action === 'carryOn') thread.continueGoal()
    else thread.clearGoal()
  }
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={goalActionSpoken[action]}
          disabled={!ready}
          onClick={run}
          className="shrink-0 rounded-md px-1.5 py-1 text-[13px] font-medium text-ink outline-none hover-fill focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50"
        >
          {goalActionLabel[action]}
        </button>
      </TooltipTrigger>
      <TooltipContent>{thread.isAttached ? goalActionHint[action] : 'Reconnect to change the goal'}</TooltipContent>
    </Tooltip>
  )
}

// Above the chat's message box: the goal, then background tasks, then side questions.
registerAboveComposer({
  id: 'goal',
  order: 20,
  shows: ({ thread }) => thread.goal !== null && thread.goalPhase !== null,
  render: ({ thread, contact, opened }) => {
    const phase = thread.goalPhase
    // Opened in one chat, it stays closed in the next.
    return thread.goal && phase ? <GoalBar key={contact.id} thread={thread} goal={thread.goal} phase={phase} agentName={contact.name} opened={opened} /> : null
  }
})
registerAboveComposer({
  id: 'backgroundTasks',
  order: 30,
  shows: ({ thread }) => thread.backgroundTasks.length > 0,
  render: ({ thread }) => (thread.backgroundTasks.length > 0 ? <BackgroundTasksBar tasks={thread.backgroundTasks} /> : null)
})
registerAboveComposer({
  id: 'sideQuestions',
  order: 40,
  shows: ({ thread }) => thread.sideQuestions.length > 0,
  // An answer waiting to be read goes near the top of a phone's strip.
  kind: ({ thread }) => (thread.sideQuestions.some((question) => question.answer.kind !== 'waiting') ? 'sideQuestionAnswered' : 'sideQuestions'),
  render: ({ thread }) => (
    <>
      {thread.sideQuestions.map((question) => (
        <SideQuestionCard key={question.id} question={question} onDismiss={() => thread.dismissSideQuestion(question.id)} />
      ))}
    </>
  )
})
