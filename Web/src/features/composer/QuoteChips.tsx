/**
 * Port of `ReplyChip` and `QuoteChips` (UsualUI/Thread/QuotedMessage.swift) and
 * UsualUI/Thread/ReplyField.swift.
 *
 * What your message will be, above the message box: messages you're replying to, words you quoted
 * from one and what you said to them, or that you're editing. The ✕ drops it; Escape in the box
 * drops the newest. Clicking a quote opens a field for what you say to it alone, which goes under it.
 */
import { CornerDownLeft, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { isAppleKeyboard } from '@/features/shell/keyboard'
import { replyFieldSubmits, usesTouch } from '@/features/composer/keys'
import { quoteReply } from '@/features/composer/quotes'
import { useCommandReturn } from '@/features/composer/sendKey'
import type { DraftQuote } from '@/model/drafts'

function ChipButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          onClick={onClick}
          className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-full text-secondary-ink outline-none hover:bg-ink/8 hover:text-ink focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          <X className="size-3" strokeWidth={2.5} aria-hidden="true" />
        </button>
      </TooltipTrigger>
      <TooltipContent side="top">{label}</TooltipContent>
    </Tooltip>
  )
}

/** One line of what your message will be, with a way to drop it. */
export function ReplyChip({ text, note = '', cancelLabel, edit, editTip, onCancel }: { text: string; note?: string; cancelLabel: string; edit?: () => void; editTip?: string; onCancel: () => void }) {
  const words = (
    <span className="flex min-w-0 flex-1 flex-col gap-0.5 text-left">
      <span className="truncate text-[13px] text-secondary-ink">{text}</span>
      {note !== '' && <span className="truncate text-[13px] text-ink">{note}</span>}
    </span>
  )
  return (
    <div className={`flex min-h-[34px] items-center gap-2 rounded-[12px] bg-ink/8 pr-1 pl-3 ${note === '' ? '' : 'py-1.5'}`}>
      {edit ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={edit}
              aria-label={note === '' ? text : `${text}. Your reply: ${note}`}
              className="flex min-w-0 flex-1 cursor-pointer rounded-[8px] outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              {words}
            </button>
          </TooltipTrigger>
          <TooltipContent side="top">{editTip}</TooltipContent>
        </Tooltip>
      ) : (
        words
      )}
      <ChipButton label={cancelLabel} onClick={onCancel} />
    </div>
  )
}

/**
 * The quotes waiting above the message box, oldest first. Past four they scroll, so a long list
 * doesn't push the conversation off a phone's screen.
 */
export function QuoteChips({ quotes, onChange, focusBox }: { quotes: DraftQuote[]; onChange: (quotes: DraftQuote[]) => void; focusBox: () => void }) {
  /** The quote whose reply is open, by its place in the list. */
  const [editing, setEditing] = useState<number | null>(null)
  const list = useRef<HTMLDivElement>(null)
  // The newest is the one just added.
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight })
  }, [quotes.length])
  const setNote = (index: number, note: string) => onChange(quotes.map((quote, place) => (place === index ? { ...quote, note } : quote)))
  return (
    <div ref={list} className="thin-scroll flex max-h-[168px] flex-col gap-1 overflow-y-auto rounded-[12px]" aria-label="Quotes in your message" role="group">
      {quotes.map((quote, index) => (
        <Popover
          key={`${index}:${quote.author}:${quote.excerpt}`}
          open={editing === index}
          onOpenChange={(open) => {
            if (!open && editing === index) {
              setEditing(null)
              focusBox()
            }
          }}
        >
          <PopoverAnchor asChild>
            <div>
              <ReplyChip
                text={`${quote.author}: ${quote.excerpt}`}
                note={quoteReply(quote)}
                cancelLabel={`Don’t reply to ${quote.author}`}
                editTip={quoteReply(quote) === '' ? 'Reply to this quote' : 'Change your reply'}
                edit={() => setEditing(index)}
                onCancel={() => {
                  setEditing(null)
                  onChange(quotes.filter((_, place) => place !== index))
                  focusBox()
                }}
              />
            </div>
          </PopoverAnchor>
          <PopoverContent side="top" align="start" className="w-[320px] max-w-[calc(100vw-2rem)] p-3">
            <ReplyField
              excerpt={quote.excerpt}
              note={quote.note}
              onNote={(note) => setNote(index, note)}
              onSubmit={() => {
                setEditing(null)
                focusBox()
              }}
            />
          </PopoverContent>
        </Popover>
      ))}
    </div>
  )
}

/**
 * Your answer to one quote, typed beside it. It grows to a few lines as you type. Its keys are the
 * message box's: Return keeps it (⌘Return if that's how you send) and Shift-Return starts a line;
 * by touch Return starts a line and the button keeps it. Left empty, the quote goes on its own.
 */
export function ReplyField({ excerpt, note, onNote, onSubmit }: { excerpt: string; note: string; onNote: (note: string) => void; onSubmit: () => void }) {
  const commandReturn = useCommandReturn()
  const field = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    const element = field.current
    if (!element) return
    element.style.height = 'auto'
    element.style.height = `${Math.min(element.scrollHeight, 6 * 20 + 6)}px`
  }, [note])
  return (
    <div className="flex flex-col gap-2">
      <p className="line-clamp-2 border-l-2 border-secondary-ink/50 pl-2 text-[13px] text-secondary-ink" aria-label={`Replying to ${excerpt}`}>
        {excerpt}
      </p>
      <div className="flex items-end gap-2">
        <textarea
          ref={field}
          autoFocus
          rows={1}
          value={note}
          placeholder="Reply"
          aria-label="Your reply to this quote"
          onChange={(event) => onNote(event.target.value)}
          onKeyDown={(event) => {
            if (replyFieldSubmits(event.nativeEvent, commandReturn, usesTouch(), isAppleKeyboard())) {
              event.preventDefault()
              onSubmit()
            }
          }}
          className="thin-scroll min-h-6 flex-1 resize-none bg-transparent py-0.5 text-[14px] leading-5 text-ink outline-none placeholder:text-secondary-ink"
        />
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              aria-label="Add Reply"
              onClick={onSubmit}
              className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-full text-secondary-ink outline-none hover:bg-ink/8 hover:text-ink focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              <CornerDownLeft className="size-3.5" aria-hidden="true" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="top">Keep this quote and your reply</TooltipContent>
        </Tooltip>
      </div>
    </div>
  )
}
