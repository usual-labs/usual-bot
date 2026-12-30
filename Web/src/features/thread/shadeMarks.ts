/**
 * Marks how much each sentence of a reply matters (`replyLevels.ts`) once its Markdown is parsed: runs of
 * sentences that don't stand out go in a span the page colours, and what stands out stays as it is. A list
 * item carries its first line's level too, for its bullet or number.
 *
 * The sentences come from the Markdown and their places from what it became, so they're matched by their
 * letters and digits alone. When one can't be found nothing is marked: a reply half shaded says the wrong
 * lines matter.
 */
import { createContext } from 'react'
import type { HastNode } from '@/features/thread/markText'
import type { Level } from '@/model/chat/shades/replyLevels'

/** One piece of Markdown's sentences, and each one's level. */
export interface Shading {
  sentences: readonly string[]
  levels: readonly Level[]
}

/** What the person had said before a message, by its item; `null` where replies aren't shaded. */
export const AskedContext = createContext<((item: number) => string) | null>(null)

/** Not in the sentences: code, tables, drawings and formulas. */
const skipped = new Set(['pre', 'table', 'script', 'style', 'svg', 'math'])
const blocks = new Set(['p', 'ul', 'ol', 'li', 'blockquote', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'pre', 'table', 'div', 'hr', 'section', 'details', 'summary'])

const isFormula = (node: HastNode) => [node.properties?.className].flat().some((name) => typeof name === 'string' && /^(?:katex|math)/.test(name))
const isSkipped = (node: HastNode) => skipped.has(node.tagName ?? '') || isFormula(node)

/** Between two blocks: no reply has one. */
const gap = '\u0000'
const isSpace = (letter: string) => letter === gap || /\s/.test(letter)
const lettersOf = (text: string) => text.replace(/[^\p{L}\p{N}]/gu, '')

export function rehypeShades(shading: Shading) {
  return (tree: HastNode) => {
    const said = new Said(tree)
    if (said.place(shading)) said.mark(tree)
  }
}

class Said {
  /** Every word outside code and tables, in order. */
  private text = ''
  private readonly places = new Map<HastNode, { from: number; to: number }>()
  /** Each letter's level; none for spaces. */
  private levels: Array<Level | undefined> = []

  constructor(tree: HastNode) {
    this.read(tree)
  }

  private read(node: HastNode) {
    if (isSkipped(node)) return
    if (blocks.has(node.tagName ?? '')) this.text += gap
    const from = this.text.length
    if (node.type === 'text') this.text += node.value ?? ''
    for (const child of node.children ?? []) this.read(child)
    this.places.set(node, { from, to: this.text.length })
  }

  /** Works out each letter's level. False when a sentence isn't there. */
  place({ sentences, levels }: Shading): boolean {
    let letters = ''
    const at: number[] = []
    let index = 0
    for (const letter of this.text) {
      if (/[\p{L}\p{N}]/u.test(letter)) {
        letters += letter
        for (let unit = 0; unit < letter.length; unit++) at.push(index + unit)
      }
      index += letter.length
    }
    let next = 0
    let end = 0
    for (const [number, sentence] of sentences.entries()) {
      const words = lettersOf(sentence)
      const found = letters.indexOf(words, next)
      if (found === -1) return false
      next = found + words.length
      // With the marks that touch it: a quote before it, a full stop after.
      let from = at[found]
      while (from > end && !isSpace(this.text[from - 1])) from--
      end = at[next - 1] + 1
      while (end < this.text.length && !isSpace(this.text[end])) end++
      for (let letter = from; letter < end; letter++) if (!isSpace(this.text[letter])) this.levels[letter] = levels[number]
    }
    return true
  }

  mark(node: HastNode) {
    if (!node.children || isSkipped(node)) return
    const children: HastNode[] = []
    let run: { level: Level; nodes: HastNode[] } | null = null
    const close = () => {
      if (run && run.level !== 'key') children.push({ type: 'element', tagName: 'span', properties: { dataShade: run.level }, children: run.nodes })
      else if (run) children.push(...run.nodes)
      run = null
    }
    const add = (level: Level | null, child: HastNode) => {
      // A space or a line break goes on with what's before it.
      if (level === null) return void (run ? run.nodes : children).push(child)
      if (run?.level !== level) {
        close()
        run = { level, nodes: [] }
      }
      run!.nodes.push(child)
    }
    for (const child of node.children) {
      if (child.type === 'text') {
        for (const part of this.parts(child)) add(part.level, { type: 'text', value: part.text })
        continue
      }
      const level = child.type === 'element' && !blocks.has(child.tagName ?? '') && !isSkipped(child) ? this.levelOf(child) : 'mixed'
      if (level !== 'mixed') {
        add(level, child)
        continue
      }
      close()
      this.mark(child)
      children.push(child)
    }
    close()
    node.children = children
    if (node.tagName === 'li') {
      const { from, to } = this.places.get(node)!
      const first = this.levels.slice(from, to).find((level) => level !== undefined)
      if (first && first !== 'key') node.properties = { ...node.properties, dataShadeMark: first }
    }
  }

  private levelOf(node: HastNode): Level | null | 'mixed' {
    const place = this.places.get(node)
    let level: Level | null = null
    for (let at = place?.from ?? 0; at < (place?.to ?? 0); at++) {
      const here = this.levels[at]
      if (here === undefined) continue
      if (level !== null && level !== here) return 'mixed'
      level = here
    }
    return level
  }

  /** A text's runs of one level, spaces with what's before them. */
  private parts(node: HastNode): Array<{ level: Level | null; text: string }> {
    const { from, to } = this.places.get(node)!
    const parts: Array<{ level: Level | null; text: string }> = []
    for (let at = from; at < to; at++) {
      const level = this.levels[at] ?? null
      const last = parts.at(-1)
      if (last && (level === null || level === last.level)) last.text += this.text[at]
      else parts.push({ level, text: this.text[at] })
    }
    return parts
  }
}
