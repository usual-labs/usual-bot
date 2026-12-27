/**
 * Port of UsualUI/Thread/FindHighlight.swift: Find's phrase, marked where a matched message draws it,
 * faint in the messages that hold it and bright in the one shown. Drawn with the browser's own
 * highlights (`CSS.highlights`), so no message is drawn again for a mark; a browser without them
 * shows the bar beside a match only (`FindMarkBar`).
 */
import { type RefObject, useEffect } from 'react'
import type { ChatFinder } from '@/features/thread/chatFinder'
import { FindPhrase } from '@/model/search/findPhrase'

/** What draws a text on its own, as `drawnTexts` counts. */
const blocks = 'p,li,h1,h2,h3,h4,h5,h6,td,th,blockquote,pre,dt,dd,[data-find-text]'
/** Where a message's words are: a reply's Markdown, and yours. */
const words = '.message-markdown,[data-find-text]'
/** Words the message doesn't say: spoken ones, formulas, and a block's own buttons. */
const skipped = '.sr-only,[aria-hidden="true"],.katex,button,[data-find-skip]'

interface Piece {
  node: Node
  /** Where its words start in the block's text, and how many there are. */
  start: number
  length: number
  /** A link shown as a short label: found by the address the reply wrote, and marked whole. */
  whole: boolean
}

/** Every place `phrase` is drawn in `message`, in order. */
export function phraseMarks(message: Element, phrase: FindPhrase): Range[] {
  const texts = new Map<Element, { text: string; pieces: Piece[] }>()
  const add = (node: Node, block: Element, text: string, whole: boolean) => {
    const known = texts.get(block) ?? { text: '', pieces: [] }
    known.pieces.push({ node, start: known.text.length, length: text.length, whole })
    known.text += text
    texts.set(block, known)
  }
  const roots = [...message.querySelectorAll(words)]
  if (message.matches(words)) roots.push(message)
  for (const root of roots) {
    const walker = message.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, (node) => {
      if (!(node instanceof Element)) return NodeFilter.FILTER_ACCEPT
      return node.matches(skipped) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT
    })
    let link: Element | null = null
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const element = node instanceof Element ? node : node.parentElement
      const block = element?.closest(blocks)
      if (!block || !root.contains(block)) continue
      const written = node instanceof Element ? node.getAttribute('data-written') : null
      if (written !== null) {
        link = node as Element
        add(node, block, written, true)
      } else if (node.nodeType === Node.TEXT_NODE && !link?.contains(node)) add(node, block, node.nodeValue ?? '', false)
      else if (node.nodeName === 'BR') add(node, block, '\n', false)
    }
  }
  const marks: Range[] = []
  for (const { text, pieces } of texts.values()) {
    let last: Range | null = null
    for (const found of phrase.ranges(text)) {
      const first = pieces.find((piece) => piece.start + piece.length > found.start)
      const end = pieces.findLast((piece) => piece.start < found.end)
      if (!first || !end) continue
      const range = message.ownerDocument.createRange()
      if (first.whole || first.node.nodeName === 'BR') range.setStartBefore(first.node)
      else range.setStart(first.node, found.start - first.start)
      if (end.whole || end.node.nodeName === 'BR') range.setEndAfter(end.node)
      else range.setEnd(end.node, found.end - end.start)
      // The phrase twice in one address marks its link once.
      if (last && first.whole && last.compareBoundaryPoints(Range.START_TO_START, range) === 0) continue
      marks.push(range)
      last = range
    }
  }
  return marks
}

const canMark = typeof CSS !== 'undefined' && 'highlights' in CSS && typeof Highlight === 'function'

/** Marks the phrase in the messages built in `scroller`, again whenever what's found or drawn changes. */
export function useFindMarks(finder: ChatFinder | null, scroller: RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!finder || !canMark) return
    let frame: number | null = null
    const draw = () => {
      frame = null
      const phrase = finder.isFinding ? FindPhrase.parse(finder.query) : null
      if (!phrase || !scroller.current) return clear()
      const faint: Range[] = []
      const bright: Range[] = []
      for (const row of scroller.current.querySelectorAll('[data-item-id]')) {
        const mark = finder.mark(Number(row.getAttribute('data-item-id')))
        if (mark) (mark === 'current' ? bright : faint).push(...phraseMarks(row, phrase))
      }
      CSS.highlights.set('find-match', new Highlight(...faint))
      CSS.highlights.set('find-current', new Highlight(...bright))
    }
    // After the page is drawn, once for however many changes came together.
    const soon = () => {
      frame ??= requestAnimationFrame(draw)
    }
    // Rows built as you scroll, or a reply being written: only while Find is open.
    const watched = new MutationObserver(soon)
    let watching = false
    const changed = () => {
      if (finder.isFinding !== watching) {
        watching = finder.isFinding
        if (watching && scroller.current) watched.observe(scroller.current, { childList: true, subtree: true, characterData: true })
        else watched.disconnect()
      }
      soon()
    }
    const unsubscribe = finder.subscribe(changed)
    changed()
    return () => {
      unsubscribe()
      watched.disconnect()
      if (frame !== null) cancelAnimationFrame(frame)
      clear()
    }
  }, [finder, scroller])
}

function clear() {
  CSS.highlights.delete('find-match')
  CSS.highlights.delete('find-current')
}
