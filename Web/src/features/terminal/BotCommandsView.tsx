/**
 * The commands the Bot ran in this chat, oldest first, as a terminal would have shown them: each
 * command, then what it printed and how it ended. Read only. A reloaded chat has the commands
 * alone: Hermes's history keeps no tool's result.
 */
import { useEffect, useRef } from 'react'
import { cn } from '@/lib/utils'
import { terminalCommands } from '@/model/chat/botCommand'
import type { StepState, TranscriptItem } from '@/model/chat/transcriptItem'
import { commandEnding } from '@/model/terminal/botCommands'

const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })

export function BotCommandsView({ botName, items }: { botName: string; items: readonly TranscriptItem[] }) {
  const commands = terminalCommands([...items])
  const end = useRef<HTMLDivElement>(null)
  const newest = commands.at(-1)?.step
  const newestOutput = newest?.output
  const newestState = newest?.state
  // Pinned to the newest, as the tab opens and as commands arrive.
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' })
  }, [commands.length, newestOutput, newestState])
  if (!commands.length) {
    return <p className="flex h-full items-center justify-center px-6 text-center font-mono text-[12px] text-terminal-secondary-ink">No commands in this chat yet.</p>
  }
  return (
    <div className="h-full overflow-y-auto p-2.5 font-mono text-[12px] leading-[1.45] select-text" role="log" aria-label={`${botName}’s commands`}>
      <ol className="flex flex-col gap-2.5">
        {commands.map(({ step, date }, place) => {
          const ending = commandEnding(step)
          return (
            // By its place: a long chat's history can have one tool call twice.
            <li key={place} className="flex flex-col gap-[3px]">
              <div className="flex items-baseline gap-2">
                <span className={cn('size-1.5 shrink-0 translate-y-[-1px] rounded-full', dot(step.state))} aria-hidden="true" />
                {date !== null && <span className="shrink-0 text-terminal-secondary-ink">{time.format(date)}</span>}
                <span className="break-all whitespace-pre-wrap text-terminal-ink">$ {step.command ?? step.context}</span>
              </div>
              {step.output && <pre className="pl-3.5 break-all whitespace-pre-wrap text-terminal-ink/75">{step.output}</pre>}
              {ending && <span className={cn('pl-3.5', step.state === 'failed' ? 'text-terminal-failed' : 'text-terminal-secondary-ink')}>{ending}</span>}
            </li>
          )
        })}
      </ol>
      <div ref={end} />
    </div>
  )
}

function dot(state: StepState): string {
  if (state === 'running') return 'bg-online'
  if (state === 'failed') return 'bg-terminal-failed'
  return 'bg-terminal-secondary-ink'
}
