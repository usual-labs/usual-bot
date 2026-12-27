/**
 * Port of HermesKit/Chat/AgentAlert.swift's `plain`. The alert itself (`AgentAlert`) is in
 * cachedThread.ts; what a chat alerts about is in `ChatThread` (`announce…`).
 */
import { parseWidgetDirective, widgetSentWords } from '@/model/chat/widgetDirective'

/** Inline Markdown's words: bold and code as plain words, links and images by their text. */
export function inlineWords(line: string): string {
  return line
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__|~~)(?=\S)([\s\S]*?\S)\1/g, '$2')
    .replace(/(^|[^\w*])[*_](?=\S)([^*_]*?\S)[*_](?=$|[^\w*])/g, '$1$2')
    .replace(/`+([^`]*)`+/g, '$1')
    .replace(/\\([\\`*_{}[\]()#+\-.!>~|])/g, '$1')
}

/**
 * Markdown's words on one line, as a notification shows them: no heading, list, quote, table or code
 * fence marks, bold and code as plain words, links by their text, and no widget lines ("Sent a
 * widget" when that's all there is). Not for a command to approve, where a `*` is part of the command.
 * `Integrations/usual-bot/plain.py` does the same to what the gateway pushes.
 */
export function plainMarkdown(markdown: string): string {
  let inCode = false
  let widget = false
  const lines: string[] = []
  for (const raw of markdown.split(/\r?\n/)) {
    let line = raw.trim()
    if (line === '') continue
    if (line.startsWith('```') || line.startsWith('~~~')) {
      inCode = !inCode
    } else if (inCode) {
      lines.push(line)
    } else if (parseWidgetDirective(line) !== null) {
      // A page that runs only in the chat; the rest of the message says what it is.
      widget = true
    } else if ([...line].some((character) => !'-*_=|: '.includes(character))) {
      // Any other line is a rule, a table's divider or the line under a heading.
      line = line.replace(/^(>\s*)*(#{1,6}\s+|[-*+]\s+)?/, '')
      if (line.startsWith('|')) {
        line = line
          .split('|')
          .map((cell) => cell.trim())
          .filter((cell) => cell !== '')
          .join(' · ')
      }
      lines.push(inlineWords(line))
    }
  }
  const plain = lines.join(' ').split(/\s+/).filter(Boolean).join(' ')
  return plain === '' && widget ? widgetSentWords : plain
}
