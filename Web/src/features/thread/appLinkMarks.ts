/**
 * Port of Links.swift's `appLinks`: `usualbot://` links written out in a reply become links, as
 * Markdown itself makes them only of web addresses. Code, links and maths are left alone.
 */
import { type HastNode, markText } from '@/features/thread/markText'
import { appLinkParts } from '@/model/links/appLink'

export function rehypeAppLinks() {
  return (tree: HastNode) =>
    markText(tree, (text) => {
      const parts = appLinkParts(text)
      if (!parts.some(({ isLink }) => isLink)) return null
      return parts.map((part) => (part.isLink ? { type: 'element', tagName: 'a', properties: { href: part.text }, children: [{ type: 'text', value: part.text }] } : { type: 'text', value: part.text }))
    })
}
