/** A table cell's words, each stretch in its look: the phone draws cells itself, and measures them before it does. */
import { linkParts } from '@/features/thread/textLinks'

export interface Run {
  text: string
  isBold?: boolean
  isItalic?: boolean
  isCode?: boolean
  isStruck?: boolean
  href?: string
}

const pattern = new RegExp(
  [
    String.raw`\\([\\${'`'}*_~[\](){}#+\-.!|$<>])`,
    String.raw`(?<ticks>${'`'}+)(?<code>[\s\S]*?[^${'`'}])\k<ticks>(?!${'`'})`,
    String.raw`(?<line><br\s*/?>)`,
    String.raw`\[(?<words>(?:[^[\]]|\[[^\]]*\])*)\]\(\s*<?(?<to>[^)\s>]+)>?(?:\s+["'][^)]*["'])?\s*\)`,
    String.raw`<(?<address>(?:https?://|mailto:)[^>\s]+)>`,
    String.raw`\*\*(?=\S)(?<strong>[\s\S]*?\S)\*\*(?!\*)`,
    String.raw`(?<![\p{L}\p{N}_])__(?=\S)(?<strong2>[\s\S]*?\S)__(?![\p{L}\p{N}_])`,
    String.raw`~~(?=\S)(?<struck>[\s\S]*?\S)~~`,
    String.raw`\*(?=[^\s*])(?<em>[\s\S]*?[^\s*])\*(?!\*)`,
    String.raw`(?<![\p{L}\p{N}_])_(?=[^\s_])(?<em2>[\s\S]*?[^\s_])_(?![\p{L}\p{N}_])`
  ].join('|'),
  'gu'
)
const entities: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': '’', '&nbsp;': '\u00A0' }

/** `null` for a cell with a picture or a formula in it, which the reply's own view draws. */
export function runsOf(markdown: string): Run[] | null {
  if (markdown.includes('![') || /(^|[^\\])\$[^$]*[^\\$]\$/.test(markdown)) return null
  const runs: Run[] = []
  read(markdown, {}, runs)
  return runs
}

function read(markdown: string, look: Omit<Run, 'text'>, runs: Run[]) {
  const add = (text: string, more: Omit<Run, 'text'> = {}) => {
    if (text === '') return
    const last = runs.at(-1)
    const next: Run = { ...look, ...more, text }
    if (last && last.href === next.href && last.isBold === next.isBold && last.isItalic === next.isItalic && last.isCode === next.isCode && last.isStruck === next.isStruck) last.text += text
    else runs.push(next)
  }
  const plain = (text: string) => {
    const shown = text.replace(/&(?:amp|lt|gt|quot|#39|nbsp);/g, (found) => entities[found]!)
    if (look.href !== undefined) return add(shown)
    for (const part of linkParts(shown)) add(part.text, part.kind === 'link' ? { href: part.href } : {})
  }
  let from = 0
  for (const match of markdown.matchAll(pattern)) {
    plain(markdown.slice(from, match.index))
    from = match.index + match[0].length
    const { code, line, words, to, address, strong, strong2, struck, em, em2 } = match.groups!
    if (match[1] !== undefined) add(match[1])
    else if (code !== undefined) add(/^ .* $/.test(code) && code.trim() !== '' ? code.slice(1, -1) : code, { isCode: true })
    else if (line !== undefined) add('\n')
    else if (to !== undefined) read(words!, { ...look, href: to }, runs)
    else if (address !== undefined) add(address.replace('mailto:', ''), { href: address })
    else if (strong ?? strong2) read((strong ?? strong2)!, { ...look, isBold: true }, runs)
    else if (struck !== undefined) read(struck, { ...look, isStruck: true }, runs)
    else read((em ?? em2)!, { ...look, isItalic: true }, runs)
  }
  plain(markdown.slice(from))
}
