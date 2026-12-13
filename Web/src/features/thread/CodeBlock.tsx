/**
 * Port of UsualUI/Thread/CodeBlock.swift: a fenced block in a reply, with its language and Copy
 * over it. Long lines scroll across rather than wrap, as code reads. Highlighted by shiki in the
 * page's own colours (the css-variables theme, as the file viewer's code), loaded the first time a
 * reply has code. JSON can show as a tree (JSONTree.swift); a diagram's code has Show Diagram.
 */
import { Check, Copy } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { JSONTreeView } from '@/features/thread/JSONTreeView'
import { isContainer, isJSONLanguage, jsonTree } from '@/features/thread/jsonTree'
import { useScrollCue } from '@/lib/scrollCue'
import { cn } from '@/lib/utils'

interface Token {
  content: string
  color?: string
  fontStyle?: number
}

interface Highlighter {
  codeToTokensBase: (code: string, options: { lang: string; theme: string }) => Token[][]
  loadLanguage: (lang: string) => Promise<void>
  getLoadedLanguages: () => string[]
}

const theme = 'usual-bot-thread'
let highlighter: Promise<{ shiki: Highlighter; known: Set<string> }> | null = null

async function getHighlighter() {
  highlighter ??= (async () => {
    const [{ createHighlighter, bundledLanguages }, { createCssVariablesTheme }] = await Promise.all([import('shiki'), import('shiki/core')])
    const shiki = await createHighlighter({ themes: [createCssVariablesTheme({ name: theme, variablePrefix: '--shiki-', fontStyle: true })], langs: [] })
    return { shiki: shiki as unknown as Highlighter, known: new Set(Object.keys(bundledLanguages)) }
  })()
  return highlighter
}

/** Highlighting stops past this: a huge paste isn't worth the wait. */
const highlightLimit = 50_000

const aliases: Record<string, string> = { sh: 'shellscript', shell: 'shellscript', bash: 'shellscript', zsh: 'shellscript', console: 'shellscript', py: 'python', js: 'javascript', ts: 'typescript', yml: 'yaml', md: 'markdown' }

const barButton =
  'flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-1 font-medium outline-none hover:bg-selection hover:text-ink focus-visible:ring-[3px] focus-visible:ring-ring/50'

/** `alternative`: another way to show the block, as a button by Copy: a diagram's Show Diagram. */
export function CodeBlock({ code, language, alternative }: { code: string; language: string | null; alternative?: { title: string; action: () => void } }) {
  const [lines, setLines] = useState<Token[][] | null>(null)
  const [copied, setCopied] = useState(false)
  const [showsTree, setShowsTree] = useState(false)
  // A line wider than the block scrolls across; its edge fades so you can tell.
  const scroller = useRef<HTMLPreElement>(null)
  useScrollCue(scroller, 'x')
  // Parsed for a JSON block only, to offer a tree when it is one, and remembered.
  const tree = isJSONLanguage(language) ? jsonTree(code) : null
  const offersTree = tree !== null && isContainer(tree)
  useEffect(() => {
    setLines(null)
    const lang = language ? (aliases[language.toLowerCase()] ?? language.toLowerCase()) : null
    if (!lang || code.length > highlightLimit) return
    let current = true
    void getHighlighter()
      .then(async ({ shiki, known }) => {
        if (!known.has(lang)) return
        if (!shiki.getLoadedLanguages().includes(lang)) await shiki.loadLanguage(lang)
        if (current) setLines(shiki.codeToTokensBase(code, { lang, theme }))
      })
      .catch(() => undefined)
    return () => {
      current = false
    }
  }, [code, language])

  const copy = () => {
    void navigator.clipboard?.writeText(code).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    })
  }

  return (
    <figure className="thread-code my-1 overflow-hidden rounded-[12px] border border-border bg-code-fill">
      <figcaption className="flex h-8 items-center justify-between pr-1.5 pl-3 text-[12px] text-secondary-ink">
        <span>{language || 'Code'}</span>
        <span className="flex items-center gap-1">
          {alternative && (
            <button type="button" onClick={alternative.action} className={barButton}>
              {alternative.title}
            </button>
          )}
          {offersTree && (
            <button type="button" onClick={() => setShowsTree(!showsTree)} className={barButton}>
              {showsTree ? 'Show Code' : 'Show Tree'}
            </button>
          )}
          <button type="button" onClick={copy} aria-label={copied ? 'Copied' : 'Copy code'} className={barButton}>
            {copied ? <Check className="size-3.5" aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />}
            {copied ? 'Copied' : 'Copy'}
          </button>
        </span>
      </figcaption>
      {showsTree && tree ? (
        <JSONTreeView root={tree} />
      ) : (
      <div className="scroll-cue-x [--cue-bg:var(--code-fill)]">
        <pre ref={scroller} tabIndex={0} aria-label={language ? `${language} code` : 'Code'} className="thin-scroll overflow-x-auto px-3 pb-3 font-mono text-[12.5px] leading-[1.55] text-code-ink outline-none select-text focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset">
          <code>
            {lines
              ? lines.map((line, index) => (
                  <span key={index} className={cn('block', line.length === 0 && 'min-h-[1.55em]')}>
                    {line.map((token, at) => (
                      <span key={at} style={{ color: token.color, fontStyle: (token.fontStyle ?? 0) & 1 ? 'italic' : undefined, fontWeight: (token.fontStyle ?? 0) & 2 ? 600 : undefined }}>
                        {token.content}
                      </span>
                    ))}
                  </span>
                ))
              : code}
          </code>
        </pre>
      </div>
      )}
    </figure>
  )
}
