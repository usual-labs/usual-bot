/**
 * In a chat's header while something runs besides the reply (Settings › Labs): the goal, background tasks,
 * and the commands and helpers the Bot left running. A click lists them, each with its Stop. A background
 * task has none, as Hermes can't stop one.
 */
import { Activity, Hourglass, LoaderCircle, Target } from 'lucide-react'
import { useEffect } from 'react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { HelperRow, ProcessRow } from '@/features/profile/RunningSection'
import { runningList } from '@/features/status/runningList'
import { goalDetails } from '@/features/thread/goalWording'
import { GoalButton } from '@/features/thread/SideCards'
import { cn } from '@/lib/utils'
import type { ChatThread } from '@/model/chat/ChatThread'
import { type HeaderWork, headerWork } from '@/model/chat/chatPlaces'
import type { Contact } from '@/model/contact'
import { useModel } from '@/model/observable'
import { useThread } from '@/model/react'
import { useLabs } from '@/model/settings/labs'

export function RunningButton({ contact, size, isNarrow = false, className }: { contact: Contact; size: number; /** The number alone. */ isNarrow?: boolean; className?: string }) {
  const thread = useThread(contact.id)
  const { clearBox } = useLabs()
  const list = useModel(runningList)
  const work = clearBox && thread ? headerWork(thread) : null
  const isOpen = list.chat === contact.id
  const isGone = work === null
  // The last of it ended: the next to start doesn't open the list by itself.
  useEffect(() => {
    if (isGone && isOpen) runningList.show(null)
  }, [isGone, isOpen])
  useEffect(() => () => runningList.show(null), [contact.id])
  if (!work || !thread) return null
  const isGoalAlone = work.count === 1 && work.goal !== null
  const Icon = isGoalAlone ? Target : Activity
  return (
    <Popover open={isOpen} onOpenChange={(open) => runningList.show(open ? contact.id : null)}>
      <PopoverTrigger asChild>
        <button
          type="button"
          data-slot="running-button"
          aria-label={work.spoken}
          className={cn('inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full bg-floating px-3 text-[13px] font-semibold whitespace-nowrap text-ink tabular-nums shadow-float outline-none hover-fill focus-visible:ring-[3px] focus-visible:ring-ring/50', className)}
          style={{ height: size }}
        >
          <Icon className="size-4 shrink-0 text-online" aria-hidden="true" />
          {isNarrow ? !isGoalAlone && work.count : work.words}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={8} aria-label="Running" className="thin-scroll max-h-[min(440px,70vh)] w-[340px] max-w-[calc(100vw-24px)] divide-y divide-border overflow-y-auto rounded-2xl border-border bg-floating p-0 shadow-float">
        <Running thread={thread} work={work} name={contact.name} />
      </PopoverContent>
    </Popover>
  )
}

function Running({ thread, work: { goal, tasks, work }, name }: { thread: ChatThread; work: HeaderWork; name: string }) {
  return (
    <>
      {goal && (
        <section aria-label="Goal" className="flex items-start gap-2.5 px-3.5 py-3">
          <span aria-hidden="true" className="flex h-5 items-center">
            {goal.phase === 'waiting' ? <Hourglass className="size-4 text-secondary-ink" /> : <Target className="size-4 text-online" />}
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <p className="text-[14px] text-ink select-text">{goal.goal.text}</p>
            {goalDetails(goal.goal, goal.phase, name, !thread.isAttached && !thread.isDemo).map((line) => (
              <p key={line} className="text-[12px] text-secondary-ink">
                {line}
              </p>
            ))}
          </div>
          <GoalButton thread={thread} action="stop" />
        </section>
      )}
      {tasks.map(({ id, task }) => (
        <div key={id} className="flex items-start gap-2.5 px-3.5 py-2.5">
          <span aria-hidden="true" className="flex h-5 items-center">
            <LoaderCircle className="size-4 text-secondary-ink motion-safe:animate-spin" />
          </span>
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="line-clamp-3 text-[14px] text-ink">{task}</span>
            <span className="text-[12px] text-secondary-ink">Background task</span>
          </span>
        </div>
      ))}
      {work?.processes.map((process) => <ProcessRow key={process.id} thread={thread} process={process} isAlone={false} />)}
      {work?.helpers.map((helper) => <HelperRow key={helper.id} thread={thread} helper={helper} isAlone={false} />)}
    </>
  )
}
