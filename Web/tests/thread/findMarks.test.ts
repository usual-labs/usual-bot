// @vitest-environment jsdom
/** Port of UsualUITests' FindHighlightTests: what's marked is where the phrase is drawn (src/features/thread/findMarks.ts). */
import { describe, expect, it } from 'vitest'
import { phraseMarks } from '@/features/thread/findMarks'
import { FindPhrase } from '@/model/search/findPhrase'

const marks = (html: string, query: string) => {
  const row = document.createElement('article')
  row.innerHTML = html
  return phraseMarks(row, FindPhrase.parse(query)!).map((range) => range.toString())
}
const reply = (html: string) => `<div class="message-markdown">${html}</div>`

describe('Find’s marks', () => {
  it('crosses bold and plain, not from one block into the next', () => {
    expect(marks(reply('<p>Ship <strong>the beta</strong> build</p><p>the beta</p>'), 'ship the beta')).toEqual(['Ship the beta'])
    expect(marks(reply('<ul><li>ends here</li><li>the second</li></ul>'), 'here the')).toEqual([])
    expect(marks(reply('<p>We ship the<br>beta</p>'), 'the beta')).toEqual(['thebeta'])
  })

  it('finds a shortened link by the address written, and marks it once, whole', () => {
    const link = '<p>See <a data-written="https://github.com/usual-demo/docs-site/pull/128"><svg aria-hidden="true"></svg><span class="sr-only">Pull request </span><span>#128</span></a> now</p>'
    expect(marks(reply(link), 'docs-site')).toHaveLength(1)
    expect(marks(reply(link), 'docs-site')[0]).toContain('#128')
    expect(marks(reply(link), 'pull request')).toEqual([])
    expect(marks(reply(link), '128 now')).toHaveLength(1)
  })

  it('leaves out a block’s own buttons, formulas and names', () => {
    expect(marks(`<span>Atlas</span>${reply('<p>Atlas said</p><pre><button>Copy atlas</button><code>atlas()</code></pre><p><span class="katex">atlas</span></p>')}`, 'atlas')).toEqual(['Atlas', 'atlas'])
    expect(marks('<span data-find-text="">my own words</span>', 'own words')).toEqual(['own words'])
  })
})
