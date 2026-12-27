/**
 * Port of `ReplyButton`, the Reply popover and `ReplyPopoverPlacement` in
 * UsualUI/Thread/MessageText.swift and ReplyField.swift: with words selected in a message, Reply
 * over them, ⌘L (⌃⌘L in a browser) or the right-click menu opens a field under them for what you
 * say to them; Return quotes them in your next message with your reply under the quote. A page used
 * by touch has its own menu over a selection, so the button is a pointer's.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import type { ComposerState } from '@/features/composer/composerState'
import { usesTouch } from '@/features/composer/keys'
import { ReplyField } from '@/features/composer/QuoteChips'
import { pageSelection, selectedRange, selectionQuote, type SelectedWords } from '@/features/composer/selectionReply'
import { shortcutLabels, shortcuts } from '@/features/shell/keyboard'
import { useShortcut } from '@/features/shell/useShortcuts'
import type { Drafts } from '@/model/drafts'

const buttonHeight = 30
/** About its width, to centre it over where the drag ended. */
const buttonWidth = 90

/** `author`: whose words they are where a row doesn't say; `null` in a room, whose rows all do. */
export function ReplyToWords({ composer, drafts, author }: { composer: ComposerState; drafts: Drafts; author: string | null }) {
  const words = (): SelectedWords | null => {
    const quote = selectionQuote(pageSelection(), { fallbackAuthor: author })
    return quote && { quote, range: selectedRange() }
  }
  const replying = composer.replying
  useShortcut('replyToSelection', () => {
    const picked = words()
    if (!picked) return false
    composer.replyToWords(picked)
  })
  return (
    <>
      {!replying && !usesTouch() && <ReplyButton words={words} reply={(picked) => composer.replyToWords(picked)} />}
      {replying && (
        <ReplyPopover
          words={replying}
          done={(note) => {
            composer.replyToWords(null)
            if (note === null) return
            composer.reply(drafts, { ...replying.quote, note: note.trim() })
          }}
        />
      )}
    </>
  )
}

/** The field under the words, which stay marked while it's open: typing in it takes the page's selection. */
function ReplyPopover({ words, done }: { words: SelectedWords; done: (note: string | null) => void }) {
  const [note, setNote] = useState('')
  const { range } = words
  const anchor = useRef({ getBoundingClientRect: () => range?.getBoundingClientRect() ?? new DOMRect(window.innerWidth / 2, window.innerHeight / 2, 0, 0) })
  useEffect(() => {
    if (!range || typeof CSS === 'undefined' || !('highlights' in CSS)) return
    CSS.highlights.set('reply-words', new Highlight(range))
    return () => {
      CSS.highlights.delete('reply-words')
      // Kept or not, the words are let go of.
      window.getSelection()?.removeAllRanges()
    }
  }, [range])
  return (
    <Popover open onOpenChange={(open) => !open && done(null)}>
      <PopoverAnchor virtualRef={anchor} />
      <PopoverContent
        side="bottom"
        align="center"
        collisionPadding={8}
        aria-label="Reply to the selected words"
        // The box takes the keyboard once they're quoted (`ComposerState.reply`).
        onCloseAutoFocus={(event) => event.preventDefault()}
        // Escape ends text being composed (Japanese, Chinese) first.
        onEscapeKeyDown={(event) => event.isComposing && event.preventDefault()}
        className="w-[400px] max-w-[calc(100vw-16px)] p-3"
      >
        <ReplyField excerpt={words.quote.excerpt} note={note} onNote={setNote} onSubmit={() => done(note)} />
      </PopoverContent>
    </Popover>
  )
}

interface Place {
  words: SelectedWords
  left: number
  top: number
}

/** A small pill over a selection: centred over where the drag ended, just above its first line, and not far past the text's leading edge. */
function placeOver(words: SelectedWords): Place | null {
  const { range } = words
  const selection = window.getSelection()
  if (!range || !selection) return null
  const bounds = range.getBoundingClientRect()
  const inside = (range.startContainer.parentElement?.closest('main') ?? document.documentElement).getBoundingClientRect()
  if (bounds.width === 0 || bounds.bottom < inside.top || bounds.top > inside.bottom) return null
  let end = bounds.right
  if (selection.focusNode) {
    const focus = document.createRange()
    focus.setStart(selection.focusNode, selection.focusOffset)
    const at = focus.getBoundingClientRect()
    if (at.height > 0) end = at.left
  }
  return { words, left: Math.min(Math.max(end - buttonWidth / 2, bounds.left - 8), inside.right - buttonWidth - 8), top: Math.max(bounds.top - buttonHeight - 4, inside.top + 8) }
}

function ReplyButton({ words, reply }: { words: () => SelectedWords | null; reply: (words: SelectedWords) => void }) {
  const [place, setPlace] = useState<Place | null>(null)
  const read = useRef(words)
  useLayoutEffect(() => {
    read.current = words
  })
  useEffect(() => {
    let frame: number | null = null
    /** Once the drag ends, not under the pointer as it goes. */
    let dragging = false
    const look = () => {
      frame = null
      const picked = dragging ? null : read.current()
      setPlace(picked && placeOver(picked))
    }
    const soon = () => {
      frame ??= requestAnimationFrame(look)
    }
    const down = () => (dragging = true)
    const up = () => {
      dragging = false
      soon()
    }
    document.addEventListener('selectionchange', soon)
    document.addEventListener('pointerdown', down, true)
    document.addEventListener('pointerup', up, true)
    document.addEventListener('pointercancel', up, true)
    document.addEventListener('scroll', soon, { capture: true, passive: true })
    window.addEventListener('resize', soon)
    return () => {
      if (frame !== null) cancelAnimationFrame(frame)
      document.removeEventListener('selectionchange', soon)
      document.removeEventListener('pointerdown', down, true)
      document.removeEventListener('pointerup', up, true)
      document.removeEventListener('pointercancel', up, true)
      document.removeEventListener('scroll', soon, { capture: true })
      window.removeEventListener('resize', soon)
    }
  }, [])
  const key = useMemo(() => shortcutLabels(shortcuts.replyToSelection)[0], [])
  if (!place) return null
  return createPortal(
    <button
      type="button"
      data-slot="reply-to-words"
      aria-label="Reply"
      aria-description="Reply to the selected words"
      // Pressing it keeps the selection.
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => reply(place.words)}
      style={{ left: place.left, top: place.top, height: buttonHeight }}
      className="fixed z-40 flex cursor-pointer items-center gap-1.5 rounded-full border border-ink/12 bg-floating pr-1.5 pl-3 text-[13px] font-medium text-ink shadow-[0_2px_6px_rgb(0_0_0/0.18)] outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      Reply
      <kbd className="rounded-[5px] bg-ink/8 px-[5px] py-px font-sans text-secondary-ink">{key}</kbd>
    </button>,
    document.body
  )
}
