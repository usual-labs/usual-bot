/**
 * Port of UsualUI/Profile/RoutineRunView.swift: one past run, read-only. The conversation of a
 * Bot's run in the chat's bubbles, or what a script-only run printed, which the gateway sends only
 * the start of.
 */
import { LoaderCircle } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Streamdown } from 'streamdown'
import { Button } from '@/components/ui/button'
import { describeError } from '@/gateway/errors'
import { cn } from '@/lib/utils'
import type { Routine } from '@/model/routines/routine'
import type { RoutineList } from '@/model/routines/RoutineList'
import { type RoutineRun, type RunMessage, runStatusWords, runWentWrong } from '@/model/routines/run'
import { SheetForm } from '@/features/profile/SheetForm'
import { useShell } from '@/features/shell/ShellContext'
import { runOutcome, runWhen } from '@/features/routines/routineWords'

/** One past run, read-only: the conversation of a Bot's run, or what a script-only run printed, which the gateway sends only the start of. */
export function RunPage({ list, routine, run, agentName, back }: { list: RoutineList; routine: Routine; run: RoutineRun; agentName: string; back: () => void }) {
  const [messages, setMessages] = useState<RunMessage[] | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const load = useCallback(async () => {
    if (run.isScriptOnly) return
    try {
      setMessages(await list.transcript(run))
      setProblem(null)
    } catch (error) {
      setProblem(`Couldn’t open this run: ${describeError(error)}`)
    }
  }, [list, run])
  useEffect(() => {
    void load()
  }, [load])
  return (
    // A transcript, not a form: only Back, as on the Mac.
    <SheetForm title={routine.name} back={{ label: `Back to ${routine.name}`, perform: back }}>
      <p className={cn('text-[12.5px]', runWentWrong(run) ? 'text-danger' : 'text-secondary-ink')}>
        {runWhen(run)} · {runStatusWords(run.status)}
      </p>
      {/* Why it failed, didn't start or was stopped, when the gateway says. */}
      {run.reason && <p className={cn('text-[13.5px] select-text', runWentWrong(run) ? 'text-danger' : 'text-ink')}>{runOutcome(run)}</p>}
      {run.isScriptOnly ? (
        <>
          {run.preview && <Bubble role="assistant" text={run.preview} />}
          <p className="text-[12.5px] text-secondary-ink">A script ran. This is the start of what it printed.</p>
        </>
      ) : messages ? (
        <div className="flex flex-col gap-2.5">
          {messages.length === 0 && (
            <p className="text-[13.5px] text-secondary-ink">{emptyNote(run)}</p>
          )}
          {messages.map((message, index) => (
            <Bubble key={index} role={message.role} text={message.text ?? ''} toolName={message.toolName} agentName={agentName} />
          ))}
        </div>
      ) : problem ? (
        <div className="flex flex-col items-start gap-2 text-[13px] text-secondary-ink">
          <p>{problem}</p>
          <Button type="button" variant="outline" size="sm" onClick={() => void load()}>
            Try Again
          </Button>
        </div>
      ) : (
        <div className="flex justify-center py-5" role="status" aria-label="Loading the run">
          <LoaderCircle className="size-4 animate-spin text-secondary-ink" aria-hidden="true" />
        </div>
      )}
    </SheetForm>
  )
}

/** Markdown in a bubble, styled as the file viewer's. */
const markdown =
  '[&_a]:text-new-line [&_a]:underline [&_blockquote]:border-l-2 [&_blockquote]:border-border [&_blockquote]:pl-3 [&_blockquote]:text-secondary-ink [&_code]:rounded [&_code]:bg-code-fill [&_code]:px-1 [&_code]:font-mono [&_code]:text-[0.9em] [&_h1]:my-2 [&_h1]:text-[1.25em] [&_h1]:font-semibold [&_h2]:my-2 [&_h2]:text-[1.15em] [&_h2]:font-semibold [&_h3]:my-1.5 [&_h3]:font-semibold [&_li]:my-0.5 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:my-1 [&_p:first-child]:mt-0 [&_p:last-child]:mb-0 [&_ul]:list-disc [&_ul]:pl-5'

/**
 * A message of a run as the chat shows it: the routine's prompt in a bubble on the right, the Bot's
 * words in Markdown on the left, in a bubble only on the phone layout, and a tool as a line.
 */
function Bubble({ role, text, toolName, agentName }: { role: string; text: string; toolName?: string; agentName?: string }) {
  const { isPhone } = useShell()
  if (role === 'tool') return <p className="px-1 text-[12px] text-secondary-ink">Used {toolName ?? 'a tool'}</p>
  if (!text.trim()) return null
  const mine = role === 'user'
  return (
    <div className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
      <div
        className={cn(
          'message-text min-w-0 break-words select-text',
          (mine || isPhone) && 'max-w-[85%] rounded-bubble px-3.5 py-2',
          mine ? 'bg-user-bubble whitespace-pre-wrap text-user-bubble-ink' : cn('text-ink', isPhone && 'bg-bubble', markdown)
        )}
      >
        <span className="sr-only">{mine ? 'The routine’s instructions: ' : `${agentName ?? 'The Bot'}: `}</span>
        {mine ? text : <Streamdown mode="static">{text}</Streamdown>}
      </div>
    </div>
  )
}

function emptyNote(run: RoutineRun): string {
  switch (run.status) {
    case 'running':
      return 'It’s still running. Nothing has been said yet.'
    case 'didNotRun':
      return 'Hermes stopped it before it started, so nothing was said.'
    case 'missed':
      return 'It didn’t run, so nothing was said.'
    default:
      return 'Nothing was said in this run.'
  }
}
