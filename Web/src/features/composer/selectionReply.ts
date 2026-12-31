/**
 * Reply to a selection (⌘L; ⌃⌘L in a browser, which keeps ⌘L): words selected in a message become a quote above the message box, with what you
 * say to them, typed in a field at the selection (`ReplyToWords`).
 *
 * A message row says whose it is with `data-quote-author` (and, in a room, the member's handle in
 * `data-quote-mention`), so the quote names them. Only a message's own words are answered: not a status,
 * a time, a name, a card or a notice, and not a message that hasn't gone.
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
  return selection && selection.rangeCount > 0 && !selection.isCollapsed ? wordsOf(selection.getRangeAt(0)) : null
}

/** From the first selected word to the last. A triple click selects up to the start of the next paragraph or table, which would put Reply over there. */
function wordsOf(selected: Range): Range {
  const words = selected.cloneRange()
  const root = selected.commonAncestorContainer
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  let found = false
  for (let node = root instanceof Text ? root : walker.nextNode(); node; node = walker.nextNode()) {
    if (!selected.intersectsNode(node)) {
      if (found) break
      continue
    }
    const text = node.nodeValue ?? ''
    const from = node === selected.startContainer ? selected.startOffset : 0
    const part = text.slice(from, node === selected.endContainer ? selected.endOffset : text.length)
    if (part.trim() === '') continue
    if (!found) words.setStart(node, from + part.length - part.trimStart().length)
    words.setEnd(node, from + part.trimEnd().length)
    found = true
  }
  return words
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

/** What a message says, apart from what's around it in its row: Markdown, plain text, and what else is marked as its words. */
const messageWords = '.message-markdown, [data-find-text], [data-quote-words]'

/** Whether a selection starts in words someone wrote. */
export function isInWords(anchor: Node | null): boolean {
  const element = anchor instanceof Element ? anchor : anchor?.parentElement
  return !!element?.closest(messageWords)
}

/** The quote for the selected words, or `null` when they aren't words of a message in `chat`: a side chat is open beside the main one. */
export function selectionQuote(selection: SelectionLike | null, chat: string): DraftQuote | null {
  if (!selection || selection.text.trim() === '' || !isInWords(selection.anchor)) return null
  const row = selection.anchor?.closest('[data-quote-author]')
  const author = row?.getAttribute('data-quote-author')
  if (!row || !author || row.closest('[data-chat]')?.getAttribute('data-chat') !== chat) return null
  return quoteOfSelection(author, selection.text, row.getAttribute('data-quote-mention'))
}
