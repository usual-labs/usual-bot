// A reply written a line per item shows a line per item, as the Mac draws it: one break, not a blank line.
import { describe, expect, it } from 'vitest'
import { rehypeSingleBreaks } from '@/features/thread/singleBreaks'

type Node = { type: string; tagName?: string; value?: string; children?: Node[] }
const text = (value: string): Node => ({ type: 'text', value })
const element = (tagName: string, children: Node[] = []): Node => ({ type: 'element', tagName, children })
/** As `mdast-util-to-hast` turns a hard break: `<br>`, then a newline of its own. */
const hardBreak = (): Node[] => [element('br'), text('\n')]
const shown = (node: Node): string => (node.type === 'text' ? (node.value ?? '') : node.tagName === 'br' ? '⏎' : (node.children ?? []).map(shown).join(''))

describe('a reply’s line breaks', () => {
  it('break the line once, leaving no newline after the break for pre-wrap to draw again', () => {
    const tree = element('root', [element('p', [text('line 1'), ...hardBreak(), text('line 2'), ...hardBreak(), element('strong', [text('line 3')])])])
    rehypeSingleBreaks()(tree)
    expect(shown(tree)).toBe('line 1⏎line 2⏎line 3')
  })

  it('leaves code and text without breaks as they are', () => {
    const tree = element('root', [element('pre', [element('code', [text('a\nb\n')])]), element('p', [text('one\ntwo')])])
    rehypeSingleBreaks()(tree)
    expect(shown(tree)).toBe('a\nb\none\ntwo')
  })
})
