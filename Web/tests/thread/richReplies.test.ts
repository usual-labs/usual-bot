/**
 * Port of UsualUITests/RichReplyTests.swift (src/features/thread/mathText.ts, jsonTree.ts and
 * tableTools.ts): which `$` is maths, JSON keeping its order, and tables sorting and copying.
 */
import { describe, expect, it } from 'vitest'
import { reportedHeight } from '@shared/renderedFrame'
import { mathSpans, withMath } from '@/features/thread/mathText'
import { initiallyOpen, jsonRows, parseJSONTree, summary } from '@/features/thread/jsonTree'
import { nextSort, numberIn, sortedOrder, tableCSV, tableHTML, tableMarkdown, tableModel, type TableModel, type TreeNode } from '@/features/thread/tableTools'

describe('maths', () => {
  it("doesn't take prices for maths", () => {
    expect(mathSpans('It costs $5 and $10, or ~$6 a month.')).toEqual([])
    expect(mathSpans('Between $5/$6 a seat')).toEqual([])
  })

  it('finds inline formulas', () => {
    const spans = mathSpans('where $r_i(d)$ is a rank and \\(k\\) a constant')
    expect(spans.map((span) => span.tex)).toEqual(['r_i(d)', 'k'])
    expect(spans.every((span) => !span.display)).toBe(true)
  })

  it('leaves code spans and escaped dollars alone', () => {
    expect(mathSpans('Run `echo $HOME$` and pay \\$5$')).toEqual([])
  })

  it('writes inline formulas the way Streamdown reads them', () => {
    expect(withMath('With $k = 60$, a page scores $\\tfrac{2}{61}$.')).toBe('With $$k = 60$$, a page scores $$\\tfrac{2}{61}$$.')
    expect(withMath('Costs $5 and $10.')).toBe('Costs $5 and $10.')
    expect(withMath('```\necho $a$\n```')).toBe('```\necho $a$\n```')
  })

  it('makes a formula on its own lines a block', () => {
    expect(withMath('Score:\n\\[\n\\frac{1}{k + r}\n\\]\nThat’s all.')).toBe('Score:\n\n$$\n\\frac{1}{k + r}\n$$\n\nThat’s all.')
    expect(withMath('$$x^2$$')).toBe('$$\nx^2\n$$\n')
  })

  it('leaves an unclosed formula and one that goes on as text', () => {
    expect(withMath('$$ is what we call it\nand that’s that')).toBe('$$ is what we call it\nand that’s that')
    expect(withMath('$$x$$ is the score.')).toBe('$$x$$ is the score.')
  })

  it('takes a diagram frame’s report only when it makes sense', () => {
    expect(reportedHeight({ type: 'rendered', height: 120.4 })).toBe(121)
    expect(reportedHeight({ type: 'failed' })).toBe('failed')
    expect(reportedHeight({ type: 'rendered', height: -1 })).toBeNull()
    expect(reportedHeight('rendered')).toBeNull()
  })
})

describe('JSON trees', () => {
  it('keep keys in the order written', () => {
    const node = parseJSONTree('{"z": 1, "2": 2, "a": [true, null, "x\\"y"], "m": {}}')
    expect(node?.kind).toBe('object')
    if (node?.kind !== 'object') return
    expect(node.pairs.map((pair) => pair.key)).toEqual(['z', '2', 'a', 'm'])
    expect(node.pairs[2].value).toEqual({ kind: 'array', items: [{ kind: 'bool', value: true }, { kind: 'null' }, { kind: 'string', value: 'x"y' }] })
    expect(summary(node.pairs[2].value)).toBe('[3 items]')
  })

  it("aren't made of what isn't JSON", () => {
    expect(parseJSONTree('{"a": 1,}')).toBeNull()
    expect(parseJSONTree('{"a": 1} trailing')).toBeNull()
    expect(parseJSONTree('')).toBeNull()
    expect(parseJSONTree('[01]')).toBeNull()
  })

  it('open the top two levels at first', () => {
    const node = parseJSONTree('{"a": {"b": {"c": 1}}, "d": 2}')!
    expect(jsonRows(node, initiallyOpen(node)).map((row) => row.label)).toEqual([null, 'a', 'b', 'd'])
  })
})

describe('tables', () => {
  const text = (value: string): TreeNode => ({ type: 'text', value })
  const element = (tagName: string, children: TreeNode[], properties: Record<string, unknown> = {}): TreeNode => ({ type: 'element', tagName, properties, children })
  function table(rows: string[][]): TableModel {
    const node = element('table', [
      element('thead', [element('tr', [element('th', [text('Name')]), element('th', [text('Cost')], { align: 'right' })])]),
      element('tbody', rows.map((row) => element('tr', row.map((cell) => element('td', [text(cell)])))))
    ])
    return tableModel(node)!
  }
  const names = (model: TableModel, order: number[]) => order.map((index) => model.rows[index][0].text)

  it('sort numbers as numbers, empty cells last', () => {
    const prices = table([
      ['Qdrant', '~$40 a month'],
      ['pgvector', ''],
      ['Turbopuffer', '~$6 a month'],
      ['Big', '1,200']
    ])
    expect(names(prices, sortedOrder(prices, { column: 1, ascending: true }))).toEqual(['Turbopuffer', 'Qdrant', 'Big', 'pgvector'])
    expect(names(prices, sortedOrder(prices, { column: 1, ascending: false }))).toEqual(['Big', 'Qdrant', 'Turbopuffer', 'pgvector'])
  })

  it('sort words the way Finder does', () => {
    const rows = table([
      ['item 10', '1'],
      ['item 2', '2'],
      ['Apple', '3']
    ])
    expect(names(rows, sortedOrder(rows, { column: 0, ascending: true }))).toEqual(['Apple', 'item 2', 'item 10'])
  })

  it('copy as Markdown and CSV, in the order shown', () => {
    const rows = table([
      ['a, b', 'say "hi"'],
      ['c|d', '2']
    ])
    const order = [0, 1]
    expect(tableMarkdown(rows, order)).toBe('| Name | Cost |\n| --- | ---: |\n| a, b | say "hi" |\n| c\\|d | 2 |')
    expect(tableCSV(rows, order)).toBe('Name,Cost\n"a, b","say ""hi"""\nc|d,2')
    expect(tableCSV(rows, [1, 0]).split('\n')[1]).toBe('c|d,2')
  })

  it('keep a cell’s styling in Markdown', () => {
    const node = element('table', [
      element('thead', [element('tr', [element('th', [text('A')])])]),
      element('tbody', [element('tr', [element('td', [element('strong', [text('bold')]), text(' and '), element('a', [text('link')], { href: 'https://docs.example.com' })])])])
    ])
    expect(tableMarkdown(tableModel(node)!, [0]).split('\n')[2]).toBe('| **bold** and [link](https://docs.example.com) |')
  })

  it('find a cell’s number past its signs', () => {
    expect(numberIn('−3.5%')).toBe(-3.5)
    expect(numberIn('$1,200.50')).toBe(1200.5)
    expect(numberIn('nothing extra')).toBeNull()
  })
})

describe('a table’s card', () => {
  it('sorts up, down, then back to the Bot’s order with clicks on one column', () => {
    const up = nextSort(null, 1)
    expect(up).toEqual({ column: 1, ascending: true })
    const down = nextSort(up, 1)
    expect(down).toEqual({ column: 1, ascending: false })
    expect(nextSort(down, 1)).toBeNull()
    expect(nextSort(down, 0)).toEqual({ column: 0, ascending: true })
  })

  it('copies as a table too, in the order shown', () => {
    const cell = (text: string) => ({ text, markdown: text })
    const table: TableModel = { header: [cell('Name'), cell('Price')], rows: [[cell('A & B'), cell('<5')], [cell('C'), cell('2')]], alignments: ['leading', 'trailing'] }
    expect(tableHTML(table, [1, 0])).toBe(
      '<table><thead><tr><th style="text-align:left">Name</th><th style="text-align:right">Price</th></tr></thead><tbody><tr><td style="text-align:left">C</td><td style="text-align:right">2</td></tr><tr><td style="text-align:left">A &amp; B</td><td style="text-align:right">&lt;5</td></tr></tbody></table>'
    )
  })
})
