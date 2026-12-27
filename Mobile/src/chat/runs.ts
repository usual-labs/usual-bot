/** A table cell's words, each stretch in its look: the phone draws cells itself, and measures them before it does. */
import { inlinePieces, type Look, thing } from './inline'

export type Run = Look & { text: string }

/** `null` for a cell with a picture or a formula in it, which the reply's own view draws. */
export function runsOf(markdown: string): Run[] | null {
  const runs: Run[] = []
  for (const { text, look } of inlinePieces(markdown)) {
    if (text === thing) return null
    const last = runs.at(-1)
    if (last && last.href === look.href && last.isBold === look.isBold && last.isItalic === look.isItalic && last.isCode === look.isCode && last.isStruck === look.isStruck) last.text += text
    else runs.push({ ...look, text })
  }
  return runs
}
