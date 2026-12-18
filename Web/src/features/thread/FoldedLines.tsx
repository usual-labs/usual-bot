/**
 * Port of UsualUI/Thread/LiveCards.swift (`FoldedRow`, `ProgressLines`, `TodoLine`, `HelperLine`),
 * (the helpers' line is HelperRows.tsx's), TranscriptView.swift's `ActivityLine`, `StepRow`, `NoticeLine` and `CommandOutput`, Bubbles.swift's
 * `WorkingRow`, ReplyTimeLine.swift's `ReplyElapsed` and ResultLine.swift's `ReportPeek`: the quiet lines between messages.
 */
import { ChevronRight, Circle, CircleCheck, CircleDashed, ListChecks, LoaderCircle, type LucideIcon } from 'lucide-react'
import { createContext, type ReactNode, useContext, useEffect, useState } from 'react'
import { AgentAvatar } from '@/components/avatar/AgentAvatar'
import type { Contact } from '@/model/contact'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { Helper, Todo } from '@/model/chat/liveActivity'
import { shownSeconds, spokenSeconds } from '@/model/chat/replyTime'
import type { ToolStep } from '@/model/chat/transcriptItem'
import { cn } from '@/lib/utils'
import { current, duration, activityLine, symbol as stepsSymbol, verb } from '@/features/thread/activitySummary'
import type { WorkingWords } from '@/features/thread/transcriptRows'
import { HelperLine } from '@/features/thread/HelperRows'
import { MessageMarkdown } from '@/features/thread/MessageText'

/** The Bot this conversation is with, for its working avatar; `null` in a room. */
export const ChatContactContext = createContext<Contact | null>(null)

/**
 * One quiet line that opens onto its rows: an icon, what happened and a chevron. Tool activity,
 * to-do lists, helpers and Hermes's own results all fold this way, so they look and open alike. The
 * rows hang off a thin rail under the icon, so they read as belonging to their line.
 */
export function FoldedRow({
  icon: Icon,
  danger = false,
  opens = true,
  openByDefault = false,
  label,
  spoken,
  children
}: {
  /** What a screen reader says for the line, when `label` isn't plain words (the working row's status). */
  spoken?: string
  /** Before the label; none when the label brings its own, as the working avatar does. */
  icon?: LucideIcon
  danger?: boolean
  /** `false` for a line with nothing behind it: no chevron, and it doesn't open. */
  opens?: boolean
  /** Open until you fold it, as a run of steps is while it runs. It folds once this turns `false`, unless you opened it yourself. */
  openByDefault?: boolean
  label: ReactNode
  children?: ReactNode
}) {
  const [chosen, setChosen] = useState<boolean | null>(null)
  const expanded = opens && (chosen ?? openByDefault)
  const line = (
    <span className="flex min-w-0 items-center gap-1.5 text-[13px] text-secondary-ink">
      {Icon && <Icon aria-hidden="true" className={cn('size-3.5 shrink-0', danger && 'text-danger')} />}
      <span className="min-w-0 truncate">{label}</span>
      {opens && <ChevronRight aria-hidden="true" className={cn('size-3 shrink-0 transition-transform', expanded && 'rotate-90')} />}
    </span>
  )
  return (
    <div className="flex w-full min-w-0 flex-col gap-1">
      {opens ? (
        <button type="button" aria-expanded={expanded} aria-label={spoken} onClick={() => setChosen(!expanded)} className="flex max-w-full cursor-pointer rounded-md py-0.5 text-left outline-none hover:text-ink focus-visible:ring-[3px] focus-visible:ring-ring/50">
          {line}
        </button>
      ) : (
        <div className="py-0.5">{line}</div>
      )}
      {expanded && <div className="ml-[7px] flex min-w-0 flex-col gap-1.5 border-l-[1.5px] border-secondary-ink/35 pl-3.5">{children}</div>}
    </div>
  )
}

export function Caption({ text }: { text: string }) {
  return <p className="text-[12.5px] font-medium text-secondary-ink">{text}</p>
}

export function NoticeLine({ text }: { text: string }) {
  return <p className="w-full text-center text-[13px] text-secondary-ink">{text}</p>
}

/** What a Hermes command printed: terminal text, so monospaced and never wrapped (its columns line up); wide output scrolls sideways. */
export function CommandOutput({ text }: { text: string }) {
  return (
    <pre tabIndex={0} className="thin-scroll max-w-full overflow-x-auto rounded-[12px] bg-selection/60 p-3 font-mono text-[12.5px] text-ink outline-none select-text focus-visible:ring-[3px] focus-visible:ring-ring/50">
      {text}
    </pre>
  )
}

const peekLines = 8
/** Helpers write paragraphs on one line each, so lines alone don't keep the peek short. */
const peekCharacters = 700

/** The start of `text` the peek shows, or `text` itself when it's short enough to show whole. Cut at a line, or at a word when the first line alone runs long. */
export function peekOf(text: string): string {
  const lines = text.split('\n')
  if (!(lines.length > peekLines + 2 || [...text].length > peekCharacters + 200)) return text
  const kept: string[] = []
  let characters = 0
  for (const line of lines.slice(0, peekLines)) {
    if (kept.length > 0 && characters + line.length > peekCharacters) break
    kept.push(line)
    characters += line.length + 1
  }
  let peek = kept.join('\n')
  if (peek.length > peekCharacters) {
    const cut = peek.slice(0, peekCharacters)
    const space = cut.lastIndexOf(' ')
    peek = (space > 0 ? cut.slice(0, space) : cut) + '…'
  }
  return peek
}

/** A report's first lines, fading out, with Show All under them, so a long one doesn't scroll in a box of its own inside the chat. */
export function ReportPeek({ text, style }: { text: string; style: 'code' | 'markdown' }) {
  const [all, setAll] = useState(false)
  const peek = peekOf(text)
  const folds = peek !== text
  const faded = folds && !all
  const shown = faded ? peek : text
  const lines = text.split('\n').length
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <div className={cn('min-w-0', faded && '[mask-image:linear-gradient(to_bottom,black_70%,transparent)]')}>
        {style === 'code' ? <pre className="thin-scroll overflow-x-auto rounded-[12px] bg-code-fill p-3 font-mono text-[12.5px] text-ink select-text">{shown}</pre> : <MessageMarkdown text={shown} />}
      </div>
      {folds && (
        <button type="button" onClick={() => setAll(!all)} className="w-fit cursor-pointer text-[12.5px] font-medium text-secondary-ink outline-none hover:text-ink focus-visible:ring-[3px] focus-visible:ring-ring/50">
          {all ? 'Show Less' : `Show All ${lines} Lines`}
        </button>
      )}
    </div>
  )
}

/** What a Bot is doing, in grey, beside its avatar with the working dot, and how long the reply has gone. */
export function WorkingRow({ words }: { words: WorkingWords }) {
  const contact = useContext(ChatContactContext)
  const elapsed = useReplyElapsed(words.since ?? null)
  return (
    <span role="status" className="flex min-h-7 min-w-0 items-center gap-2 pl-2">
      {contact && <AgentAvatar contact={{ ...contact, activity: 'working' }} size={24} />}
      <span aria-label={words.spoken ?? words.text} className="truncate text-[13px] text-secondary-ink">
        {words.text}
      </span>
      {elapsed && (
        <span aria-label={elapsed.spoken} className="shrink-0 text-[13px] text-secondary-ink tabular-nums">
          {elapsed.text}
        </span>
      )}
    </span>
  )
}

/** Seconds between updates of the running reply's time. */
const pace = 5000

/**
 * How long the running reply has gone, after the working words: "· 25s". It moves on every few
 * seconds, not every second. The first few go unsaid: a time starting at 0 reads as a stalled clock.
 */
export function useReplyElapsed(since: number | null): { text: string; spoken: string } | null {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (since === null) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), pace)
    return () => clearInterval(timer)
  }, [since])
  if (since === null) return null
  const seconds = (now - since) / 1000
  return seconds >= pace / 1000 ? { text: `· ${shownSeconds(seconds)}`, spoken: spokenSeconds(seconds) } : null
}

/** While it runs, only the newest steps, so the line grows by a few rows at most. */
const liveSteps = 3

/** One quiet line for a run of tool calls, or what's happening now; click to see each step. */
export function ActivityLine({ steps, agentName, working }: { steps: readonly ToolStep[]; agentName: string; working: WorkingWords | null }) {
  const running = current(steps)
  const now = running ? { text: running } : working
  const failed = steps.some((step) => step.state === 'failed')
  const shown = now ? steps.slice(-liveSteps) : steps
  return (
    <FoldedRow
      icon={now ? undefined : stepsSymbol(steps)}
      danger={failed}
      openByDefault={now !== null}
      label={now ? <WorkingRow words={now} /> : activityLine(steps, agentName)}
      // A button's name skips the status inside it, so the working words are said here too.
      spoken={now ? `${agentName}: ${now.spoken ?? now.text}` : undefined}
    >
      {shown.length < steps.length && <p className="text-[12.5px] text-secondary-ink">{steps.length - shown.length} earlier steps</p>}
      {shown.map((step) => (
        <StepRow key={step.id} step={step} />
      ))}
    </FoldedRow>
  )
}

function StepRow({ step }: { step: ToolStep }) {
  const detail = step.summary ?? (step.duration !== undefined ? duration(step.duration) : null)
  return (
    <div className="flex items-baseline gap-3 font-mono text-[12.5px]">
      <span className="w-[52px] shrink-0 truncate text-secondary-ink">{verb(step.name)}</span>
      <span className="line-clamp-2 min-w-0 flex-1 break-all text-ink">{step.context || step.name}</span>
      {step.state === 'running' && <LoaderCircle className="size-3 shrink-0 animate-spin self-center text-secondary-ink" aria-label="Running" />}
      {step.state === 'failed' && <span className="shrink-0 text-danger">failed</span>}
      {step.state === 'done' && detail && <span className="max-w-[40%] shrink-0 truncate text-secondary-ink">{detail}</span>}
    </div>
  )
}

/** A to-do list and helpers: the running turn's, or those a finished turn kept in its place. `thread`: the chat whose live ones these are, for the helpers' controls. */
export function ProgressLines({ todos, helpers, thread = null }: { todos: readonly Todo[]; helpers: readonly Helper[]; thread?: ChatThread | null }) {
  return (
    <div className="flex flex-col gap-3">
      {todos.length > 0 && <TodoLine todos={todos} />}
      {helpers.length > 0 && <HelperLine helpers={helpers} thread={thread} />}
    </div>
  )
}

const todoState: Record<Todo['status'], string> = { done: 'Done', active: 'In progress', pending: 'To do', cancelled: 'To do' }

function TodoLine({ todos }: { todos: readonly Todo[] }) {
  const done = todos.filter((todo) => todo.status === 'done').length
  const active = todos.find((todo) => todo.status === 'active')
  const summary = `${done} of ${todos.length} done` + (active ? ` · ${active.text}` : '')
  return (
    <FoldedRow icon={ListChecks} label={summary}>
      {todos.map((todo) => (
        <LiveRow key={todo.id} icon={todo.status === 'done' ? CircleCheck : todo.status === 'active' ? CircleDashed : Circle} muted={todo.status === 'done'} text={todo.text} spoken={`${todoState[todo.status]}: ${todo.text}`} />
      ))}
    </FoldedRow>
  )
}

export function LiveRow({ icon: Icon, muted = false, danger = false, text, detail, spoken }: { icon: LucideIcon; muted?: boolean; danger?: boolean; text: string; detail?: string; spoken: string }) {
  return (
    <div role="listitem" aria-label={spoken} className="flex items-baseline gap-2 text-[13px]">
      <Icon aria-hidden="true" className={cn('size-3.5 shrink-0 translate-y-0.5', danger ? 'text-danger' : muted ? 'text-secondary-ink' : 'text-ink')} />
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className={cn(muted ? 'text-secondary-ink' : 'text-ink')}>{text}</span>
        {detail && <span className="truncate text-[12px] text-secondary-ink">{detail}</span>}
      </span>
    </div>
  )
}
