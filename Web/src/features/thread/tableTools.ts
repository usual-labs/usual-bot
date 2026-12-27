/**
 * Port of UsualUI/Thread/TableTools.swift's `MarkdownTable` sorting and copying, for a table
 * Streamdown drew: it's read from the table's HTML tree (`node`), which Streamdown hands the view.
 */

export type Alignment = 'leading' | 'center' | 'trailing'

export interface TableCell {
  /** The cell's words, for sorting and CSV. */
  text: string
  /** The cell as Markdown, inline styling kept. */
  markdown: string
}

export interface TableModel {
  header: TableCell[]
  rows: TableCell[][]
  alignments: Alignment[]
}

/** Which column a table is sorted by, and which way. */
export interface TableSort {
  column: number
  ascending: boolean
}

/** The bits of a HAST node this reads. */
export interface TreeNode {
  type: string
  tagName?: string
  value?: string
  properties?: Record<string, unknown>
  children?: TreeNode[]
}

const elements = (node: TreeNode | undefined, ...tags: string[]) => (node?.children ?? []).filter((child) => child.type === 'element' && tags.includes(child.tagName ?? ''))

/** The table in `node` (a `<table>`), or `null` when it isn't one with a header. */
export function tableModel(node: TreeNode | undefined): TableModel | null {
  if (!node || node.tagName !== 'table') return null
  const head = elements(node, 'thead')[0]
  const body = elements(node, 'tbody')[0]
  const headerRow = elements(head, 'tr')[0]
  if (!headerRow) return null
  const headerCells = elements(headerRow, 'th', 'td')
  const rows = elements(body, 'tr').map((row) => elements(row, 'td', 'th').map(cell))
  return { header: headerCells.map(cell), rows, alignments: headerCells.map(alignment) }
}

function alignment(node: TreeNode): Alignment {
  const properties = node.properties ?? {}
  const value = String(properties.align ?? /text-align:\s*(\w+)/.exec(String(properties.style ?? ''))?.[1] ?? '')
  if (value === 'center') return 'center'
  if (value === 'right') return 'trailing'
  return 'leading'
}

function cell(node: TreeNode): TableCell {
  return { text: plain(node).trim(), markdown: inlineMarkdown(node).trim() }
}

function plain(node: TreeNode): string {
  if (node.type === 'text') return node.value ?? ''
  if (node.tagName === 'br') return ' '
  return (node.children ?? []).map(plain).join('')
}

function inlineMarkdown(node: TreeNode): string {
  if (node.type === 'text') return (node.value ?? '').replaceAll('|', '\\|').replaceAll('\n', ' ')
  const inner = () => (node.children ?? []).map(inlineMarkdown).join('')
  switch (node.tagName) {
    case 'code':
      return `\`${plain(node)}\``
    case 'strong':
    case 'b':
      return `**${inner()}**`
    case 'em':
    case 'i':
      return `*${inner()}*`
    case 'del':
    case 's':
      return `~~${inner()}~~`
    case 'a': {
      const href = node.properties?.href
      return typeof href === 'string' ? `[${inner()}](${href})` : inner()
    }
    case 'br':
      return ' '
    default:
      return inner()
  }
}

type Key = { kind: 'empty' } | { kind: 'number'; value: number } | { kind: 'words'; value: string }

function key(text: string): Key {
  const trimmed = text.trim()
  if (trimmed === '' || trimmed === '—' || trimmed === '-') return { kind: 'empty' }
  const value = numberIn(trimmed)
  return value === null ? { kind: 'words', value: trimmed } : { kind: 'number', value }
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

function compare(a: Key, b: Key): number {
  if (a.kind === 'number' && b.kind === 'number') return a.value - b.value
  if (a.kind === 'number') return -1
  if (b.kind === 'number') return 1
  if (a.kind === 'words' && b.kind === 'words') return collator.compare(a.value, b.value)
  return 0
}

/** The number a cell starts with, past a currency sign or "~": "−3.5%", "$1,200", "~40 ms". */
export function numberIn(text: string): number | null {
  let rest = text
  while (rest !== '' && '~≈<>$€£¥ '.includes(rest[0])) rest = rest.slice(1)
  let digits = ''
  if (rest[0] === '-' || rest[0] === '−' || rest[0] === '+') {
    if (rest[0] !== '+') digits = '-'
    rest = rest.slice(1)
  }
  while (rest !== '' && '$€£'.includes(rest[0])) rest = rest.slice(1)
  for (const character of rest) {
    if (/[0-9.]/.test(character)) digits += character
    else if (character === ',') continue
    else break
  }
  if (!/[0-9]/.test(digits)) return null
  const value = Number(digits)
  return Number.isFinite(value) ? value : null
}

/**
 * The rows' order sorted by `sort`'s column, as indexes. Numbers sort as numbers ("~$40 a month" is
 * 40, "1,200" is 1200) and come before words; empty cells go last either way; equal rows keep their
 * order. No sort: the order written.
 */
export function sortedOrder(table: TableModel, sort: TableSort | null): number[] {
  const order = table.rows.map((_, index) => index)
  if (!sort || sort.column < 0 || sort.column >= table.header.length) return order
  const keys = table.rows.map((row) => key(row[sort.column]?.text ?? ''))
  return order.sort((a, b) => {
    const left = keys[a]
    const right = keys[b]
    if (left.kind === 'empty' && right.kind === 'empty') return a - b
    if (left.kind === 'empty') return 1
    if (right.kind === 'empty') return -1
    const result = compare(left, right)
    if (result === 0) return a - b
    return sort.ascending ? result : -result
  })
}

/** The table as Markdown, in the order shown, alignment and inline styling kept. */
export function tableMarkdown(table: TableModel, order: readonly number[]): string {
  const line = (cells: TableCell[]) => `| ${cells.map((each) => each.markdown).join(' | ')} |`
  const rule = `| ${table.alignments.map((align) => (align === 'center' ? ':---:' : align === 'trailing' ? '---:' : '---')).join(' | ')} |`
  return [line(table.header), rule, ...order.map((index) => line(table.rows[index]))].join('\n')
}

/** The table as CSV, header first, in the order shown, quoted where a cell needs it (RFC 4180). */
export function tableCSV(table: TableModel, order: readonly number[]): string {
  const quoted = (text: string) => (/[,"\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text)
  return [table.header, ...order.map((index) => table.rows[index])].map((row) => row.map((each) => quoted(each.text)).join(',')).join('\n')
}

/** What a column's sort item says: its name, or "Column 2" for one without. */
export function columnName(table: TableModel, column: number): string {
  const name = table.header[column]?.text ?? ''
  return name === '' ? `Column ${column + 1}` : name
}

/** A click on a column's name: by it ascending, then descending, then back to the Bot's order. Another column starts ascending. */
export function nextSort(sort: TableSort | null, column: number): TableSort | null {
  if (sort?.column !== column) return { column, ascending: true }
  return sort.ascending ? { column, ascending: false } : null
}

const escaped = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

/** As HTML, so it pastes as a table into a spreadsheet or Notes. */
export function tableHTML(table: TableModel, order: readonly number[]): string {
  const row = (cells: TableCell[], tag: 'th' | 'td') =>
    `<tr>${cells.map((each, column) => `<${tag} style="text-align:${{ leading: 'left', center: 'center', trailing: 'right' }[table.alignments[column] ?? 'leading']}">${escaped(each.text).replaceAll('\n', '<br>')}</${tag}>`).join('')}</tr>`
  return `<table><thead>${row(table.header, 'th')}</thead><tbody>${order.map((index) => row(table.rows[index], 'td')).join('')}</tbody></table>`
}

/** The expanded table's text sizes against the chat's (UsualUI/Theme/Zoom.swift). */
export const tableZooms = [0.8, 0.9, 1, 1.15, 1.3, 1.5] as const
export const tableZoomHome = 2
