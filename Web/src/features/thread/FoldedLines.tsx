/** The quiet lines between messages. */
import { ChevronRight, type LucideIcon } from 'lucide-react'
import { createContext, type ReactNode, useContext, useState } from 'react'
import { AgentAvatar } from '@/components/avatar/AgentAvatar'
import type { Contact } from '@/model/contact'
import { cn } from '@/lib/utils'
import type { WorkingWords } from '@/features/thread/transcriptRows'
import { peekOf } from '@/features/thread/lineWords'
import { MessageMarkdown } from '@/features/thread/MessageText'
import { useReplyElapsed } from '@/features/thread/replyElapsed'

/** The Bot this conversation is with, for its working avatar; `null` in a room. */
export const ChatContactContext = createContext<Contact | null>(null)

/**
 * One quiet line that opens onto its rows: an icon, what happened and a chevron. A reply's steps,
 * messages between Bots and Hermes's own results all fold this way, so they look and open alike. The
 * rows hang off a thin rail under the icon, so they read as belonging to their line.
 */
export function FoldedRow({
  icon: Icon,
  danger = false,
  opens = true,
  label,
  openLabel = label,
  spoken,
  children
}: {
  /** What a screen reader says for the line, when `label` isn't plain words. */
  spoken?: string
  /** Before the label. */
  icon?: LucideIcon
  danger?: boolean
  /** `false` for a line with nothing behind it: no chevron, and it doesn't open. */
  opens?: boolean
  label: ReactNode
  /** In its place while it's open, for a label that starts what the rows then say whole. */
  openLabel?: ReactNode
  children?: ReactNode
}) {
  const [chosen, setChosen] = useState(false)
  const expanded = opens && chosen
  const line = (
    <span className="flex min-w-0 items-center gap-1.5 text-[13px] select-none text-secondary-ink">
      {Icon && <Icon aria-hidden="true" className={cn('size-3.5 shrink-0', danger && 'text-danger')} />}
      <span className="min-w-0 truncate">{expanded ? openLabel : label}</span>
      {opens && <ChevronRight aria-hidden="true" className={cn('size-3 shrink-0 transition-transform', expanded && 'rotate-90')} />}
    </span>
  )
  return (
    <div className="flex w-full min-w-0 flex-col gap-1">
      {opens ? (
        <button type="button" aria-expanded={expanded} aria-label={spoken} onClick={() => setChosen(!expanded)} className="flex max-w-full rounded-md py-0.5 text-left outline-none hover:text-ink focus-visible:ring-[3px] focus-visible:ring-ring/50">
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
  return <p className="text-[13px] font-medium text-secondary-ink">{text}</p>
}

/** A line in the middle of the chat with nothing behind it. `Notice.tsx` has the ones that open. */
export function NoticeLine({ text }: { text: string }) {
  return <p className="w-full text-center text-[13px] text-secondary-ink">{text}</p>
}

/** What a Hermes command printed: terminal text, so monospaced and never wrapped (its columns line up); wide output scrolls sideways. */
export function CommandOutput({ text }: { text: string }) {
  return (
    <pre tabIndex={0} data-quote-words="" className="thin-scroll max-w-full overflow-x-auto rounded-[12px] bg-selection/60 p-3 font-mono text-[13px] text-ink outline-none select-text focus-visible:ring-[3px] focus-visible:ring-ring/50">
      {text}
    </pre>
  )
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
        {style === 'code' ? <pre className="thin-scroll overflow-x-auto rounded-[12px] bg-code-fill p-3 font-mono text-[13px] text-ink select-text">{shown}</pre> : <MessageMarkdown text={shown} />}
      </div>
      {folds && (
        <button type="button" onClick={() => setAll(!all)} className="w-fit text-[13px] font-medium text-secondary-ink outline-none hover:text-ink focus-visible:ring-[3px] focus-visible:ring-ring/50">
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
    <span role="status" className="flex min-h-7 min-w-0 items-center gap-2 pl-2 select-none">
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

