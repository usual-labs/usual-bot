/**
 * Port of UsualUI/Files/FileViewer.swift's text and code view.
 *
 * Text and code in the file viewer, highlighted by shiki in the page's own colours: shiki's
 * css-variables theme, with each kind of token mapped to a colour token from src/styles.css, so it
 * follows light and dark like everything else. Plain text and languages shiki doesn't know stay
 * plain.
 */
import { useEffect, useState, type CSSProperties } from 'react'
import { codeLanguage } from '@/features/files/fileKind'

interface Token {
  content: string
  color?: string
  fontStyle?: number
}

const theme = 'usual-bot'
/** Each kind of token as one of the page's colours. */
const palette = {
  '--shiki-foreground': 'var(--code-ink)',
  '--shiki-background': 'transparent',
  '--shiki-token-keyword': 'var(--new-line)',
  '--shiki-token-string': 'var(--online)',
  '--shiki-token-string-expression': 'var(--online)',
  '--shiki-token-comment': 'var(--secondary-ink)',
  '--shiki-token-constant': 'var(--needs-you-ink)',
  '--shiki-token-function': 'var(--ink)',
  '--shiki-token-parameter': 'var(--code-ink)',
  '--shiki-token-punctuation': 'var(--secondary-ink)',
  '--shiki-token-link': 'var(--new-line)',
  '--shiki-token-inserted': 'var(--online)',
  '--shiki-token-deleted': 'var(--danger)',
  '--shiki-token-changed': 'var(--needs-you-ink)'
} as CSSProperties

let highlighter: Promise<{ codeToTokensBase: (code: string, options: { lang: string; theme: string }) => Token[][]; loadLanguage: (lang: string) => Promise<void> }> | null = null

async function getHighlighter() {
  highlighter ??= (async () => {
    const [{ createHighlighter }, { createCssVariablesTheme }] = await Promise.all([import('shiki'), import('shiki/core')])
    const made = await createHighlighter({ themes: [createCssVariablesTheme({ name: theme, variablePrefix: '--shiki-', fontStyle: true })], langs: [] })
    return made as unknown as Awaited<NonNullable<typeof highlighter>>
  })()
  return highlighter
}

/** Highlighting stops past this: a huge log isn't worth the wait. */
const highlightLimit = 200_000

export function CodeView({ text, name }: { text: string; name: string }) {
  const [lines, setLines] = useState<Token[][] | null>(null)
  const language = codeLanguage(name)
  useEffect(() => {
    setLines(null)
    if (!language || text.length > highlightLimit) return
    let current = true
    void getHighlighter()
      .then(async (shiki) => {
        await shiki.loadLanguage(language)
        if (current) setLines(shiki.codeToTokensBase(text, { lang: language, theme }))
      })
      .catch(() => undefined)
    return () => {
      current = false
    }
  }, [text, language])
  return (
    <pre className="min-h-full overflow-auto bg-code-fill p-4 font-mono text-[12.5px] leading-[1.55] text-code-ink select-text" style={palette} tabIndex={0} aria-label={name}>
      <code>
        {lines
          ? lines.map((line, index) => (
              <span key={index} className="block min-h-[1.55em]">
                {line.map((token, at) => (
                  <span key={at} style={{ color: token.color, fontStyle: (token.fontStyle ?? 0) & 1 ? 'italic' : undefined, fontWeight: (token.fontStyle ?? 0) & 2 ? 600 : undefined }}>
                    {token.content}
                  </span>
                ))}
              </span>
            ))
          : text}
      </code>
    </pre>
  )
}
