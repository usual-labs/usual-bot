/**
 * Port of DetectedText.swift's `mark`: the words in a reply's Markdown that say one of its
 * detected items (`detectedText.ts`) become `<data value="index">`, which `DetectedWords` draws.
 * Code, links and maths are left alone.
 */
import { createContext } from 'react'
import { type HastNode, markText } from '@/features/thread/markText'
import { type DetectedItem, detectedParts } from '@/model/chat/detectedText'

/** The message's items, by the index its marked words carry. */
export const DetectedItemsContext = createContext<readonly DetectedItem[]>([])

/**
 * The rehype step, given the items as its options: Streamdown keeps a processor for each set of
 * plugins by their names and options, so each message's items make their own.
 */
export function rehypeDetected(options: { items: readonly DetectedItem[] }) {
  return (tree: HastNode) =>
    markText(tree, (text) => {
      const parts = detectedParts(text, options.items)
      if (parts.length === 1 && parts[0].item === null) return null
      return parts.map((part) => (part.item === null ? { type: 'text', value: part.text } : { type: 'element', tagName: 'data', properties: { value: String(part.item) }, children: [{ type: 'text', value: part.text }] }))
    })
}
