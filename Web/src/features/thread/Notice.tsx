/** A notice in a chat: one short line, and a card with the rest behind Show More (`noticeWords`). */
import { useContext, useId, useState } from 'react'
import { askHermes } from '@/features/askHermes/askHermes'
import { CardButton } from '@/features/thread/cards/Card'
import { ChatContactContext, NoticeLine } from '@/features/thread/FoldedLines'
import { type NoticeContent, noticeRequest, noticeWords } from '@/model/chat/noticeWords'
import { cn } from '@/lib/utils'

export function Notice({ content }: { content: NoticeContent }) {
  const bot = useContext(ChatContactContext)
  const [open, setOpen] = useState(false)
  const card = useId()
  const { line, more } = noticeWords(content)
  if (!more) return <NoticeLine text={line} />
  const { rows, paragraphs, ask } = more
  return (
    <div className="flex w-full min-w-0 flex-col items-center gap-2">
      <p className="flex max-w-full flex-wrap items-center justify-center gap-x-1.5 text-center text-[13px] text-secondary-ink">
        <span className="min-w-0 break-words">{line}</span>
        <span aria-hidden="true">·</span>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={open ? card : undefined}
          aria-label={`${open ? 'Show Less' : 'Show More'}: ${line}`}
          onClick={() => setOpen(!open)}
          className="shrink-0 cursor-pointer rounded-md font-medium text-ink outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          {open ? 'Show Less' : 'Show More'}
        </button>
      </p>
      {open && (
        <div id={card} className="flex w-full max-w-[460px] min-w-0 flex-col divide-y divide-border rounded-[14px] border border-border bg-bubble/50 px-3.5 text-[13px] text-ink select-text">
          {rows.map(({ name, value, isCode }) => (
            <div key={name} className="flex items-baseline justify-between gap-4 py-2">
              <span className="min-w-0 break-words">{name}</span>
              <span className={cn('min-w-0 text-right break-words text-secondary-ink', isCode && 'shrink-0 font-mono text-[12px]')}>{value}</span>
            </div>
          ))}
          {paragraphs.map((text, index) => (
            <p key={index} className="py-2.5 break-words whitespace-pre-wrap">
              {text}
            </p>
          ))}
          {ask && (
            <div className="py-2.5">
              <CardButton className="h-7 px-3 text-[12.5px]" onClick={() => askHermes({ message: noticeRequest(ask.request, bot) })}>
                {ask.label}
              </CardButton>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
