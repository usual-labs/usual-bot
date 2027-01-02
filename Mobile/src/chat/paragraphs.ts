/** A reply's paragraphs, list items and headings as they're written, for what marks words in them: Find's phrase (`found.tsx`) and shades (`shade.ts`). */
export interface Paragraph {
  text: string
  /** Where each character of `text` was written. */
  places: number[]
}

const opening = /^[ >]*(`{3,}|~{3,})/
/** What a line starts with that isn't drawn as its words. */
const lead = /^[ \t>]*(?:#{1,6}[ \t]+|(?:[-*+]|\d{1,9}[.)])[ \t]+(?:\[[ xX]\][ \t]+)?)?/
/** Where one text ends and another starts, as Find counts them (`drawnTexts.ts`). */
const starts = /^[ \t>]*(?:#{1,6}|[-*+]|\d{1,9}[.)])[ \t]/

/** Those of `markdown`, without its code and formulas. */
export function paragraphsOf(markdown: string): Paragraph[] {
  const paragraphs: Paragraph[] = []
  let text = ''
  let places: number[] = []
  const close = () => {
    if (text !== '') paragraphs.push({ text, places })
    text = ''
    places = []
  }
  let fence: string | null = null
  let isFormula = false
  let wasQuoted = false
  let at = 0
  for (const line of markdown.split('\n')) {
    const from = at
    at += line.length + 1
    const mark = opening.exec(line)?.[1]
    if (fence !== null || mark) {
      if (fence === null) close()
      fence = fence === null ? mark! : mark?.startsWith(fence) ? null : fence
      continue
    }
    if (/^[ >]*\$\$\s*$/.test(line)) isFormula = !isFormula
    const isQuoted = /^\s*>/.test(line)
    if (isFormula || /^[ >]*(?:\$\$.*|-{3,}|\*{3,}|_{3,}|={3,}|)\s*$/.test(line) || isQuoted !== wasQuoted || starts.test(line)) close()
    wasQuoted = isQuoted
    if (isFormula || /^[ >]*\$\$/.test(line)) continue
    const skipped = lead.exec(line)![0].length
    if (skipped === line.length) continue
    if (text !== '') {
      text += '\n'
      places.push(from - 1)
    }
    text += line.slice(skipped)
    for (let index = skipped; index < line.length; index++) places.push(from + index)
    if (/^[ \t>]*#/.test(line)) close()
  }
  close()
  return paragraphs
}
