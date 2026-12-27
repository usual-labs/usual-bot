/** Tables, apart from the words around them: each has Sort, Copy and a full-size view of its own. */
import type { Alignment, TableCell, TableModel } from '@/features/thread/tableTools'

export type Piece = { kind: 'words'; text: string } | { kind: 'table'; table: TableModel }

const rule = /^ {0,3}\|?[ \t]*:?-+:?[ \t]*(\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/

/** `markdown` in order, its tables told apart. One in a quote or a list stays with its words. */
export function piecesOf(markdown: string): Piece[] {
  if (!markdown.includes('|')) return [{ kind: 'words', text: markdown }]
  const lines = markdown.split('\n')
  const pieces: Piece[] = []
  let words: string[] = []
  let fence: string | null = null
  const flush = () => {
    const text = words.join('\n').replace(/^\n+|\s+$/g, '')
    if (text !== '') pieces.push({ kind: 'words', text })
    words = []
  }
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]!
    const mark = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1]
    if (mark) fence = fence === null ? mark : mark.startsWith(fence) ? null : fence
    const next = lines[index + 1]
    if (fence === null && !mark && next !== undefined && /^ {0,3}\S/.test(line) && !/^ {0,3}([>*+-]|\d+[.)])\s/.test(line) && line.includes('|') && next.includes('-') && rule.test(next)) {
      const header = cells(line)
      const rules = cells(next)
      if (header.length === rules.length) {
        flush()
        const rows: TableCell[][] = []
        index += 2
        for (; index < lines.length && lines[index]!.trim() !== '' && lines[index]!.includes('|'); index++) {
          const row = cells(lines[index]!)
          rows.push(header.map((_, column) => row[column] ?? { text: '', markdown: '' }))
        }
        index--
        pieces.push({ kind: 'table', table: { header, rows, alignments: rules.map(alignment) } })
        continue
      }
    }
    words.push(line)
  }
  flush()
  return pieces
}

function alignment({ markdown }: TableCell): Alignment {
  const [left, right] = [markdown.startsWith(':'), markdown.endsWith(':')]
  return left && right ? 'center' : right ? 'trailing' : 'leading'
}

/** A row's cells. A bar in code, or after a backslash, is part of its words. */
function cells(line: string): TableCell[] {
  const found: string[] = []
  let cell = ''
  let inCode = false
  const row = line.trim().replace(/^\|/, '')
  for (let index = 0; index < row.length; index++) {
    const character = row[index]!
    if (character === '\\' && row[index + 1] === '|') {
      cell += '\\|'
      index++
    } else if (character === '|' && !inCode) {
      found.push(cell)
      cell = ''
    } else {
      if (character === '`') inCode = !inCode
      cell += character
    }
  }
  if (cell.trim() !== '') found.push(cell)
  return found.map((markdown) => ({ markdown: markdown.trim(), text: plain(markdown) }))
}

/** A cell's words without their styling, to sort by and to copy as CSV. */
function plain(markdown: string): string {
  return markdown
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/(\*\*|__|~~|`)/g, '')
    .replace(/(^|\W)[*_]([^*_]+)[*_](?=\W|$)/g, '$1$2')
    .replace(/\\([\\|*_`~[\]])/g, '$1')
    .trim()
}
