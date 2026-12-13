/**
 * What Find marks over the conversation: the words it found, in every message it found them in,
 * the shown one's stronger (`::highlight(find-match)` and `find-current` in thread.css). Drawn with
 * the CSS Custom Highlight API, so the messages' own markup is left alone; a browser without it
 * shows only the bars beside the messages. The Mac marks only with those bars.
 *
 * Also keeps the conversation's first lines below the bars over it (`--find-bars`), as the Mac's
 * bars sit in the scroll view's top inset.
 */
import { type RefObject, useEffect, useLayoutEffect } from 'react'
import type { ChatFinder } from '@/features/thread/chatFinder'
import { MessageSearch } from '@/model/search/messageSearch'

const matchName = 'find-match'
const currentName = 'find-current'

/** Text a message shows that isn't its words: buttons, times, what's hidden from screen readers. */
const notWords = 'button, time, [aria-hidden="true"]'

/** Marks the words while Find is open, in the conversation `bars` sit over. */
export function useFindHighlights(finder: ChatFinder, bars: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const conversation = bars.current?.parentElement
    const registry = typeof CSS !== 'undefined' && 'highlights' in CSS ? CSS.highlights : null
    if (!conversation || !registry || typeof Highlight === 'undefined') return
    let frame = 0
    const paint = () => {
      frame = 0
      const search = finder.isFinding ? MessageSearch.parse(finder.query) : null
      const matches: Range[] = []
      const current: Range[] = []
      if (search) {
        for (const row of conversation.querySelectorAll<HTMLElement>('[data-row-id]')) {
          const mark = finder.mark(Number(row.dataset.rowId))
          if (mark) (mark === 'current' ? current : matches).push(...rangesIn(row, search))
        }
      }
      registry.set(matchName, new Highlight(...matches))
      registry.set(currentName, new Highlight(...current))
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(paint)
    }
    const stop = finder.subscribe(schedule)
    // Rows come and go as the conversation scrolls and replies arrive.
    const observer = new MutationObserver(schedule)
    observer.observe(conversation, { childList: true, subtree: true, characterData: true })
    schedule()
    return () => {
      stop()
      observer.disconnect()
      cancelAnimationFrame(frame)
      registry.delete(matchName)
      registry.delete(currentName)
    }
  }, [finder, bars])
}

function rangesIn(row: HTMLElement, search: MessageSearch): Range[] {
  const ranges: Range[] = []
  const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => (node.parentElement?.closest(notWords) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT)
  })
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node as Text
    for (const found of search.rangesIn(text.data)) {
      const range = document.createRange()
      range.setStart(text, found.start)
      range.setEnd(text, found.end)
      ranges.push(range)
    }
  }
  return ranges
}

/** Tells the conversation under the bars how far down they reach, so its first lines start below them. */
export function useBarsInset(bars: RefObject<HTMLElement | null>) {
  // Before the page is drawn, so the chat never shows a frame moved.
  useLayoutEffect(() => {
    const element = bars.current
    const conversation = element?.parentElement
    if (!element || !conversation) return
    // The chat's first lines move down by what the bars add; scrolling by as much keeps the line
    // being read where it was (the log doesn't anchor itself). At the top it stays at the top, where
    // the inset is for.
    const log = conversation.querySelector<HTMLElement>('[role="log"]')
    let inset = 0
    const set = (next: number) => {
      const delta = next - inset
      inset = next
      if (next > 0) conversation.style.setProperty('--find-bars', `${next}px`)
      else conversation.style.removeProperty('--find-bars')
      if (log && delta !== 0 && log.scrollTop > 0) log.scrollTop += delta
    }
    const observer = new ResizeObserver(() => set(element.offsetTop + element.offsetHeight))
    observer.observe(element)
    set(element.offsetTop + element.offsetHeight)
    return () => {
      observer.disconnect()
      set(0)
    }
  }, [bars])
}
