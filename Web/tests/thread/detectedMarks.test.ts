// Port of DetectedTextTests.swift's `marksEveryPlaceButCodeAndLinks`, on the hast a reply's Markdown becomes.
import { describe, expect, it } from 'vitest'
import { rehypeDetected } from '@/features/thread/detectedMarks'
import type { DetectedItem } from '@/model/chat/detectedText'

type Node = { type: string; tagName?: string; value?: string; properties?: Record<string, unknown>; children?: Node[] }
const text = (value: string): Node => ({ type: 'text', value })
const element = (tagName: string, children: Node[], properties: Record<string, unknown> = {}): Node => ({ type: 'element', tagName, properties, children })
const marked = (node: Node): string[] => (node.tagName === 'data' ? [`${node.properties?.value}:${node.children?.[0]?.value}`] : (node.children ?? []).flatMap(marked))

describe('rehypeDetected', () => {
  const item: DetectedItem = { text: '(415) 555-0142', kind: { type: 'phone', number: '(415) 555-0142' }, line: '' }

  it('marks every place but code, links and maths', () => {
    const tree = element('root', [
      element('p', [
        text('Call (415) 555-0142 or '),
        element('code', [text('(415) 555-0142')]),
        text(' or '),
        element('a', [text('(415) 555-0142')], { href: 'tel:4155550142' }),
        element('span', [text('(415) 555-0142')], { className: ['katex'] })
      ]),
      element('ul', [element('li', [element('strong', [text('(415) 555-0142')])])])
    ])
    rehypeDetected({ items: [item] })(tree)
    expect(marked(tree)).toEqual(['0:(415) 555-0142', '0:(415) 555-0142'])
  })

  it('leaves text without items as it was', () => {
    const tree = element('root', [element('p', [text('Nothing to see.')])])
    rehypeDetected({ items: [item] })(tree)
    expect(tree.children?.[0].children).toEqual([text('Nothing to see.')])
  })
})
