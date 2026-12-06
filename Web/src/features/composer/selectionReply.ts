/**
 * The web's ⌘L (⌃⌘L here, as the browser keeps ⌘L) from UsualUI/Thread/MessageText.swift's
 * `replyToSelection`: words selected in a message become a quote above the message box. The Mac
 * opens a Reply field under the selection first; here the quote goes straight above the box, and
 * clicking its chip adds what you say to it.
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
  // The open chat or room, not the sidebar or a panel beside it.
  if (!anchor.closest('main')) return null
  const row = anchor.closest('[data-quote-author]')
  const author = row?.getAttribute('data-quote-author') ?? options.fallbackAuthor
  if (!author) return null
  return quoteOfSelection(author, selection.text, row?.getAttribute('data-quote-mention') ?? null)
}
