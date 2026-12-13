/**
 * Port of DetectedText.swift's `mark`: the words in a reply's Markdown that say one of its
 * detected items (`detectedText.ts`) become `<data value="index">`, which `DetectedWords` draws.
 * Code, links and maths are left alone.
 */
import { createContext } from 'react'
import { type DetectedItem, detectedParts } from '@/model/chat/detectedText'

/** The message's items, by the index its marked words carry. */
export const DetectedItemsContext = createContext<readonly DetectedItem[]>([])

interface HastNode {
  type: string
  tagName?: string
  value?: string
  properties?: Record<string, unknown>
  children?: HastNode[]
}

const leftAlone = new Set(['a', 'code', 'pre', 'script', 'style', 'svg', 'math', 'data', 'button'])

function isLeftAlone(node: HastNode): boolean {
  if (node.tagName && leftAlone.has(node.tagName)) return true
  const className = node.properties?.className
  const names = Array.isArray(className) ? className.map(String) : typeof className === 'string' ? className.split(' ') : []
  return names.some((name) => name.startsWith('katex') || name.startsWith('math'))
}

function mark(node: HastNode, items: readonly DetectedItem[]) {
  if (!node.children) return
  const children: HastNode[] = []
  for (const child of node.children) {
    if (child.type === 'text' && child.value) {
      const parts = detectedParts(child.value, items)
      if (parts.length === 1 && parts[0].item === null) children.push(child)
      else {
        for (const part of parts) {
          children.push(part.item === null ? { type: 'text', value: part.text } : { type: 'element', tagName: 'data', properties: { value: String(part.item) }, children: [{ type: 'text', value: part.text }] })
        }
      }
      continue
    }
    if (child.type === 'element' && !isLeftAlone(child)) mark(child, items)
    children.push(child)
  }
  node.children = children
}

/**
 * The rehype step, given the items as its options: Streamdown keeps a processor for each set of
 * plugins by their names and options, so each message's items make their own.
 */
export function rehypeDetected(options: { items: readonly DetectedItem[] }) {
  return (tree: HastNode) => mark(tree, options.items)
}
