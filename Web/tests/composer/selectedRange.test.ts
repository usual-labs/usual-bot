// @vitest-environment jsdom
/** Where Reply goes over selected words: at the words, wherever the browser says the selection ends. */
import { beforeEach, expect, it } from 'vitest'
import { selectedRange } from '@/features/composer/selectionReply'

const page = '<p>How people <strong>update:</strong></p>\n<div><button>Copy</button><table><tbody><tr><td>Mac</td></tr></tbody></table></div>'
const at = (selector: string) => document.querySelector(selector)!
const select = (from: [Node, number], to: [Node, number]) => window.getSelection()!.setBaseAndExtent(...from, ...to)

beforeEach(() => {
  document.body.innerHTML = page
})

it('ends at the paragraph’s last word after a triple click, not in the table below', () => {
  for (const next of [at('div'), at('button'), at('button').firstChild!, at('td')]) {
    if (next === at('td')) at('button').remove()
    select([at('p').firstChild!, 0], [next, 0])
    const range = selectedRange()!
    expect(range.endContainer).toBe(at('strong').firstChild)
    expect(range.endOffset).toBe('update:'.length)
    expect(range.toString()).toBe('How people update:')
  }
})

it('keeps to part of a word’s line, dragged either way', () => {
  const words = at('p').firstChild!
  select([words, 4], [words, 11])
  expect(selectedRange()!.toString()).toBe('people')
  select([words, 10], [words, 4])
  expect(selectedRange()!.toString()).toBe('people')
})

it('covers words across paragraphs and tables', () => {
  select([at('p').firstChild!, 4], [at('td').firstChild!, 3])
  const range = selectedRange()!
  expect(range.startOffset).toBe(4)
  expect(range.endContainer).toBe(at('td').firstChild)
})
