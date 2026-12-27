/**
 * A reply's formulas as the phone's Markdown reads them: `$…$` in a line and `$$` for one on its
 * own. Which dollars are formulas is the web's to say (`withMath`), and the rest stay money.
 */
import { withMath } from '@/features/thread/mathText'

export function phoneMath(markdown: string): string {
  const written = withMath(markdown)
  if (!written.includes('$')) return written
  let fence: string | null = null
  let isFormula = false
  return written
    .split('\n')
    .map((line) => {
      const mark = /^[ >]*(`{3,}|~{3,})/.exec(line)?.[1]
      if (mark && !isFormula) {
        if (fence === null) fence = mark
        else if (mark.startsWith(fence)) fence = null
        return line
      }
      if (fence !== null) return line
      if (/^[ >]*\$\$\s*$/.test(line)) {
        isFormula = !isFormula
        return line
      }
      if (isFormula || /^\s*\$\$[^$]+\$\$\s*$/.test(line)) return line
      return line
        .split(/(`+[^`]*`+)/)
        .map((part, index) => (index % 2 ? part : part.replace(/\$\$([^$]+)\$\$|(\\?)\$/g, (_, tex: string | undefined) => (tex === undefined ? '\\$' : `$${tex}$`))))
        .join('')
    })
    .join('\n')
}
