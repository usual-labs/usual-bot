/** A reply in bubbles (Settings › Labs): its words in them, and what isn't words between them. */
import { createContext } from 'react'
import type { HastNode } from '@/features/thread/markText'

/** Inside a Bot's message that's drawn in bubbles. */
export const InBubbles = createContext(false)

/** Puts each stretch of words in a bubble. A table stays outside, on a card of its own, as it reads cramped inside one. */
export function rehypeBubbles() {
  return (tree: HastNode) => {
    const children: HastNode[] = []
    let words: HastNode[] = []
    const close = () => {
      if (words.some((node) => node.type !== 'text' || node.value?.trim())) children.push({ type: 'element', tagName: 'div', properties: { className: ['reply-bubble'] }, children: words })
      words = []
    }
    for (const node of tree.children ?? []) {
      if (node.tagName === 'table') {
        close()
        children.push(node)
      } else words.push(node)
    }
    close()
    tree.children = children
  }
}
