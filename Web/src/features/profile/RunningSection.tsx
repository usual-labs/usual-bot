/**
 * Port of UsualUI/Profile/RunningSection.swift: first on the Bot's profile while commands it left
 * running in this chat still run: that it works in the background, for how long, and Stop. The
 * Simple view's chat has no bar for them, only the line under the name, and the name opens this;
 * the Advanced view has its bar too (`ProcessesBar`).
 */
import { LoaderCircle } from 'lucide-react'
import { PulsingDot } from '@/components/PulsingDot'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { ProfileSection } from '@/features/profile/ProfileParts'
import { useSecondsSince } from '@/features/shell/NameLine'
import { processesPlainSummary, processRunTime } from '@/model/chat/backgroundProcess'
import type { ChatThread } from '@/model/chat/ChatThread'

export function RunningSection({ thread }: { thread: ChatThread }) {
  const processes = thread.runningProcesses
  const seconds = useSecondsSince(processes.length === 0 ? null : Math.min(...processes.map((process) => process.startedAt)))
  const stopping = processes.every((process) => thread.stoppingProcesses.has(process.id))
  return (
    <ProfileSection title="Running">
      <div className="flex min-h-11 items-center gap-2 px-3.5 py-2.5">
        <PulsingDot />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-[14px] text-ink">{processesPlainSummary}</span>
          {/* How long it's run, or that Stop waits for the link. */}
          <span className="truncate text-[12px] text-secondary-ink tabular-nums">{thread.isAttached ? processRunTime(seconds ?? 0) : 'Offline'}</span>
        </span>
        {stopping ? (
          <LoaderCircle className="size-4 shrink-0 animate-spin text-secondary-ink" role="status" aria-label="Stopping" />
        ) : (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                aria-label="Stop what’s running in the background"
                aria-description={thread.isAttached ? 'Stops it, and tells the Bot.' : 'Reconnect to stop it'}
                aria-disabled={!thread.isAttached}
                onClick={() => {
                  if (!thread.isAttached) return
                  for (const process of processes) thread.stopProcess(process.id)
                }}
                className="shrink-0 cursor-pointer rounded-md px-1.5 py-1 text-[13.5px] font-medium text-ink outline-none hover:bg-selection focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-disabled:cursor-default aria-disabled:opacity-50"
              >
                Stop
              </button>
            </TooltipTrigger>
            {!thread.isAttached && <TooltipContent>Reconnect to stop it</TooltipContent>}
          </Tooltip>
        )}
      </div>
    </ProfileSection>
  )
}
