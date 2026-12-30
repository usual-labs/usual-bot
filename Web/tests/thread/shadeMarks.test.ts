// Shades each sentence on the hast a reply's Markdown becomes: whole links and bold inside one span, and nothing when a sentence can't be found.
import { describe, expect, it } from 'vitest'
import type { HastNode } from '@/features/thread/markText'
import { rehypeShades } from '@/features/thread/shadeMarks'
import type { Level } from '@/model/chat/shades/replyLevels'

const text = (value: string): HastNode => ({ type: 'text', value })
const element = (tagName: string, ...children: HastNode[]): HastNode => ({ type: 'element', tagName, properties: {}, children })
/** The tree in short: `[quiet …]` around what's shaded. */
const drawn = (node: HastNode): string => {
  if (node.type === 'text') return node.value ?? ''
  const inside = (node.children ?? []).map(drawn).join('')
  if (node.properties?.dataShade) return `[${node.properties.dataShade} ${inside}]`
  const mark = node.properties?.dataShadeMark ? `:${node.properties.dataShadeMark}` : ''
  return node.tagName === 'root' ? inside : `<${node.tagName}${mark}>${inside}</${node.tagName}>`
}
const shaded = (tree: HastNode, sentences: string[], levels: Level[]) => {
  rehypeShades({ sentences, levels })(tree)
  return drawn(tree)
}

describe('rehypeShades', () => {
  it('puts neighbours of one level in one span, with their marks, and leaves what stands out', () => {
    const tree = element('root', element('p', text('Two rows are wrong. I checked them. “Fix them?” Say yes.')))
    expect(shaded(tree, ['Two rows are wrong.', 'I checked them.', '“Fix them?”', 'Say yes.'], ['quiet', 'quiet', 'key', 'plain'])).toBe('<p>[quiet Two rows are wrong. I checked them. ]“Fix them?” [plain Say yes.]</p>')
  })

  it('keeps bold, links and code whole, and splits bold that holds two levels', () => {
    const tree = element('root', element('p', text('See '), element('a', text('the plan')), text(' in '), element('code', text('plan.md')), text('. '), element('strong', text('It’s ready. Merge it?')), text(' Or wait.')))
    expect(shaded(tree, ['See the plan in plan.md.', 'It’s ready.', 'Merge it?', 'Or wait.'], ['plain', 'plain', 'key', 'quiet'])).toBe('<p>[plain See <a>the plan</a> in <code>plan.md</code>. ]<strong>[plain It’s ready. ]Merge it?</strong> [quiet Or wait.]</p>')
  })

  it('gives a list item’s bullet its first line’s level', () => {
    const tree = element('root', element('ul', element('li', text('Done.')), element('li', element('p', text('Yours to do.')))))
    expect(shaded(tree, ['Done.', 'Yours to do.'], ['quiet', 'key'])).toBe('<ul><li:quiet>[quiet Done.]</li><li><p>Yours to do.</p></li></ul>')
  })

  it('leaves code blocks and tables alone', () => {
    const tree = element('root', element('p', text('Run this.')), element('pre', element('code', text('Run this. Then that.'))), element('table', element('td', text('Then that.'))), element('p', text('Then that.')))
    expect(shaded(tree, ['Run this.', 'Then that.'], ['key', 'quiet'])).toBe('<p>Run this.</p><pre><code>Run this. Then that.</code></pre><table><td>Then that.</td></table><p>[quiet Then that.]</p>')
  })

  it('shades nothing when a sentence isn’t there', () => {
    const tree = element('root', element('p', text('One. Two.')))
    expect(shaded(tree, ['One.', 'Three.'], ['quiet', 'quiet'])).toBe('<p>One. Two.</p>')
  })
})
