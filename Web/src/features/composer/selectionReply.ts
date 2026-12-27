/**
 * The words half of UsualUI/Thread/MessageText.swift's `replyToSelection` (⌘L; ⌃⌘L in a browser,
 * which keeps ⌘L): words selected in a message become a quote above the message box, with what you
 * say to them, typed in a field at the selection (`ReplyToWords`).
 *
 * A message row says whose it is with `data-quote-author` (and, in a room, the member's handle in
 * `data-quote-mention`), so the quote names them.
 */
import { quoteOfSelection } from '@/features/composer/quotes'
import type { DraftQuote } from '@/model/drafts'

export interface SelectionLike {
  text: string
  /** Where the selection starts. */
  anchor: Element | null
}

/** Words you're replying to, and where they are on the page (`null` where that isn't known). */
export interface SelectedWords {
  quote: DraftQuote
  range: Range | null
}

/** Where the selected words are, kept as the selection itself moves on. */
export function selectedRange(): Range | null {
  const selection = typeof window === 'undefined' ? null : window.getSelection()
  return selection && selection.rangeCount > 0 && !selection.isCollapsed ? selection.getRangeAt(0).cloneRange() : null
}

/** The selected words in the page, and the element they start in. */
export function pageSelection(): SelectionLike | null {
  const selection = typeof window === 'undefined' ? null : window.getSelection()
  if (!selection || selection.isCollapsed) return null
  // Words selected in a field are the field's: a page selection there names the field's parent.
  const active = document.activeElement
  if (active instanceof HTMLTextAreaElement || active instanceof HTMLInputElement) return null
  const node = selection.anchorNode
  const anchor = node instanceof Element ? node : (node?.parentElement ?? null)
  return { text: selection.toString(), anchor }
}

/**
 * The quote for the selected words, or `null` when they aren't in a message of this conversation:
 * in a field, outside the chat, or (in a room) in a row that doesn't say whose it is.
 */
export function selectionQuote(selection: SelectionLike | null, options: { fallbackAuthor: string | null }): DraftQuote | null {
  if (!selection || selection.text.trim() === '' || !selection.anchor) return null
  const anchor = selection.anchor
  if (anchor.closest('textarea, input, [contenteditable="true"]')) return null
  // The open conversation, not what's around it: a call's time, the sidebar, a panel beside it.
  if (!anchor.closest('[role="log"]')) return null
  const row = anchor.closest('[data-quote-author]')
  const author = row?.getAttribute('data-quote-author') ?? options.fallbackAuthor
  if (!author) return null
  return quoteOfSelection(author, selection.text, row?.getAttribute('data-quote-mention') ?? null)
}
