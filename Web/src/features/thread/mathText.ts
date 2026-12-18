/**
 * Port of UsualUI/Thread/MathText.swift: which parts of a reply are maths.
 *
 * The web typesets with Streamdown's KaTeX plugin (bundled, as in Hermes's desktop app), which reads
 * only `$$…$$`. So a reply's formulas are rewritten into that form first, by the Mac's rules: `$…$`
 * by Pandoc's rule so prices stay text, `\(…\)`, and a formula on its own lines (`$$` or `\[`).
 * The Mac typesets inline maths only in a plain paragraph, because its native text can't hold a
 * formula elsewhere; Streamdown can, so here a list item, quote or table gets its maths too.
 */

/** A formula found in a paragraph: where it is, in characters (code points), and its TeX. */
export interface MathSpan {
  start: number
  end: number
  tex: string
  display: boolean
}

const isSpace = (character: string | undefined) => character !== undefined && /\s/u.test(character)
const isDigit = (character: string | undefined) => character !== undefined && /\p{Nd}/u.test(character)

/**
 * The formulas in `text`, in order. `$…$` follows Pandoc's rule so prices aren't maths: the opening
 * `$` has a character right after it, the closing one a character right before it and no digit
 * after it, so "$5 and $10" stays as written. Code spans and `\$` are skipped.
 */
export function mathSpans(text: string): MathSpan[] {
  const chars = Array.from(text)
  const spans: MathSpan[] = []
  const find = (needle: string[], from: number): number | null => {
    for (let at = from; at + needle.length <= chars.length; at++) {
      if (needle.every((character, offset) => chars[at + offset] === character) && (at === 0 || chars[at - 1] !== '\\')) return at
    }
    return null
  }
  let index = 0
  while (index < chars.length) {
    const character = chars[index]
    if (character === '`') {
      let run = 0
      while (chars[index + run] === '`') run += 1
      const close = find(Array(run).fill('`') as string[], index + run)
      index = close === null ? index + run : close + run
      continue
    }
    if (character === '\\' && index + 1 < chars.length) {
      const end = chars[index + 1] === '(' ? find(['\\', ')'], index + 2) : null
      if (end !== null) {
        const tex = chars.slice(index + 2, end).join('').trim()
        if (tex !== '') spans.push({ start: index, end: end + 2, tex, display: false })
        index = end + 2
      } else {
        index += 2
      }
      continue
    }
    if (character !== '$') {
      index += 1
      continue
    }
    if (chars[index + 1] === '$') {
      const end = find(['$', '$'], index + 2)
      if (end !== null) {
        const tex = chars.slice(index + 2, end).join('').trim()
        if (tex !== '') spans.push({ start: index, end: end + 2, tex, display: true })
        index = end + 2
      } else {
        index += 2
      }
      continue
    }
    if (index + 1 >= chars.length || isSpace(chars[index + 1])) {
      index += 1
      continue
    }
    let end = index + 1
    let closing: number | null = null
    // Not past a blank line: a paragraph ends there.
    while (end < chars.length && (chars[end] !== '\n' || (end + 1 < chars.length && chars[end + 1] !== '\n'))) {
      if (chars[end] === '$' && chars[end - 1] !== '\\' && !isSpace(chars[end - 1]) && (end + 1 >= chars.length || !isDigit(chars[end + 1]))) {
        closing = end
        break
      }
      end += 1
    }
    if (closing !== null) {
      spans.push({ start: index, end: closing + 1, tex: chars.slice(index + 1, closing).join(''), display: false })
      index = closing + 1
    } else {
      index += 1
    }
  }
  return spans
}

/**
 * The display formula starting at `lines[index]`: its TeX and the index after its last line. `null`
 * unless the line is only an opener (`$$` or `\[`), or a whole formula ("$$x$$"), and a line ending
 * in the closer follows. So "$$x$$ is the score." stays a paragraph, and an unclosed "$$" leaves
 * every line after it as it is.
 */
export function displayFormula(lines: readonly string[], index: number): { tex: string; end: number } | null {
  const trimmed = lines[index].trim()
  for (const [opener, closer] of [
    ['$$', '$$'],
    ['\\[', '\\]']
  ]) {
    if (!trimmed.startsWith(opener)) continue
    const rest = trimmed.slice(opener.length)
    if (rest === '') {
      const tex: string[] = []
      for (let next = index + 1; next < lines.length; next++) {
        const line = lines[next].trim()
        if (line.endsWith(closer)) {
          tex.push(line.slice(0, -closer.length))
          return { tex: tex.join('\n').trim(), end: next + 1 }
        }
        tex.push(lines[next])
      }
      return null
    }
    if (!rest.endsWith(closer) || rest.length <= closer.length) return null
    const tex = rest.slice(0, -closer.length).trim()
    // "$$5 and $$6" in prose isn't a formula.
    if (tex === '' || tex.includes(opener)) return null
    return { tex, end: index + 1 }
  }
  return null
}

/** A paragraph's formulas in the form Streamdown reads: each inline one as `$$tex$$`. */
function rewriteParagraph(text: string): string {
  if (!text.includes('$') && !text.includes('\\(')) return text
  const spans = mathSpans(text)
  if (spans.length === 0) return text
  const chars = Array.from(text)
  let result = ''
  let at = 0
  for (const span of spans) {
    result += chars.slice(at, span.start).join('')
    // A `$$…$$` in the middle of words stays as written; Streamdown sets it in the line.
    result += span.display ? chars.slice(span.start, span.end).join('') : `$$${span.tex}$$`
    at = span.end
  }
  return result + chars.slice(at).join('')
}

/**
 * `markdown` with its formulas as Streamdown's KaTeX plugin reads them: display formulas as `$$`
 * blocks, inline ones as `$$…$$` in their line. Code (fenced or in backticks) is left alone.
 */
export function withMath(markdown: string): string {
  if (!markdown.includes('$') && !markdown.includes('\\(') && !markdown.includes('\\[')) return markdown
  const lines = markdown.split('\n')
  const result: string[] = []
  let paragraph: string[] = []
  let fence: string | null = null
  const endParagraph = () => {
    if (paragraph.length === 0) return
    // Indented by four after a blank line, it's code.
    const isCode = /^( {4}|\t)/.test(paragraph[0]) && (result.length === 0 || result[result.length - 1].trim() === '')
    result.push(...(isCode ? paragraph : rewriteParagraph(paragraph.join('\n')).split('\n')))
    paragraph = []
  }
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]
    const trimmed = line.replace(/^[ >]+/, '')
    if (fence !== null) {
      if (trimmed.startsWith(fence)) fence = null
      result.push(line)
      continue
    }
    const mark = /^(`{3,}|~{3,})/.exec(trimmed)?.[1]
    if (mark) {
      endParagraph()
      fence = mark[0].repeat(3)
      result.push(line)
      continue
    }
    if (line.trim() === '') {
      endParagraph()
      result.push(line)
      continue
    }
    const formula = displayFormula(lines, index)
    if (formula) {
      endParagraph()
      const indent = /^\s*/.exec(line)?.[0] ?? ''
      // Blank lines around it, so it never joins the paragraph next to it.
      if (result.length > 0 && result[result.length - 1].trim() !== '') result.push('')
      result.push(`${indent}$$`, ...formula.tex.split('\n').map((tex) => indent + tex), `${indent}$$`, '')
      index = formula.end - 1
      continue
    }
    paragraph.push(line)
  }
  endParagraph()
  return result.join('\n')
}
