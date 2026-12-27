/**
 * Port of UsualUI/Thread/FindText.swift: the texts a message draws on its own (a paragraph, a list
 * item, a table cell, a block of code, your words), for Find to count in, as the page marks them
 * (`features/thread/findMarks.ts`). Read here from the Markdown, without a parser, so the phone can
 * find in a chat it hasn't drawn.
 */
import { splitAttachments } from '@/model/chat/attachment'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import { isVoiceNote, splitVoiceNote } from '@/model/chat/voiceNote'
import { parseWidgetDirective } from '@/model/chat/widgetDirective'

/** What a message draws; none for what Find skips: tool steps, command output and Hermes's notes. */
export function drawnTexts(item: TranscriptItem): string[] {
  const content = item.content
  switch (content.kind) {
    case 'user':
      return yours(content.text)
    case 'assistant':
    case 'member':
      return drawnReply(content.text)
    case 'background':
      return drawnReply(content.result)
    case 'routine':
      return drawnReply(content.output)
    default:
      return []
  }
}

/** Your words as typed, without the attachment lines, a voice note's transcript, or what you quoted. */
function yours(text: string): string[] {
  const { text: words, attachments } = splitAttachments(text)
  const spoken = attachments.some((file) => isVoiceNote(file.path)) ? splitVoiceNote(words).text : words
  const parts: string[] = []
  let current: string[] = []
  const close = () => {
    const part = current.join('\n').trim()
    if (part !== '') parts.push(part)
    current = []
  }
  for (const line of spoken.split(/\r?\n/)) {
    if (line.startsWith('> ') || line === '>') close()
    else current.push(line)
  }
  close()
  return parts
}

const listItem = /^\s*(?:[-*+]|\d{1,9}[.)])\s+(?:\[[ xX]\]\s+)?/

/** A reply's blocks as drawn, in order. A diagram, a formula on its own line, pictures and files have no words to find. */
export function drawnReply(markdown: string): string[] {
  const texts: string[] = []
  let paragraph: string[] = []
  let code: string[] | null = null
  let fence = ''
  let isDiagram = false
  let inMath = false
  let quoted = false
  const close = () => {
    const text = drawnInline(paragraph.join('\n'))
    if (text !== '') texts.push(text)
    paragraph = []
  }
  for (const raw of markdown.replace(/\r\n?/g, '\n').split('\n')) {
    const bare = raw.replace(/^[ >]+/, '')
    if (code !== null) {
      if (bare.startsWith(fence)) {
        if (!isDiagram && code.length > 0) texts.push(code.join('\n'))
        code = null
      } else code.push(raw)
      continue
    }
    const opening = /^(`{3,}|~{3,})\s*(\S*)/.exec(bare)
    if (opening) {
      close()
      fence = opening[1].slice(0, 3)
      isDiagram = opening[2].toLowerCase() === 'mermaid'
      code = []
      continue
    }
    const line = bare.trim()
    if (line === '$$' || line === '\\[' || line === '\\]') {
      close()
      inMath = line === '\\[' || (line === '$$' && !inMath)
      continue
    }
    if (inMath) continue
    if (line === '' || /^(?:-{3,}|\*{3,}|_{3,}|={3,})$/.test(line) || line.startsWith('MEDIA:') || line.startsWith('[[audio_as') || line === '[[as_document]]' || parseWidgetDirective(line) !== null) {
      close()
      continue
    }
    if (line.startsWith('|')) {
      close()
      const cells = line.replace(/^\||\|$/g, '').split(/(?<!\\)\|/)
      if (cells.every((cell) => /^\s*:?-+:?\s*$/.test(cell))) continue
      for (const cell of cells) {
        const text = drawnInline(cell.replace(/\\\|/g, '|'))
        if (text !== '') texts.push(text)
      }
      continue
    }
    if (/^#{1,6}\s/.test(line)) {
      close()
      paragraph = [line.replace(/^#+\s+/, '').replace(/\s+#+$/, '')]
      close()
      continue
    }
    // A quote is drawn apart from the words around it.
    const inQuote = /^\s*>/.test(raw)
    if (inQuote !== quoted) close()
    quoted = inQuote
    if (listItem.test(bare)) close()
    paragraph.push(line.replace(listItem, ''))
  }
  if (code !== null && !isDiagram && code.length > 0) texts.push(code.join('\n'))
  close()
  return texts
}

/** One block's words without its Markdown marks: a link by its words, no pictures. */
export function drawnInline(markdown: string): string {
  const kept: string[] = []
  // Code and escaped marks keep every character: they wait under a private mark while the rest goes.
  const keep = (text: string) => `\uE000${kept.push(text) - 1}\uE001`
  return markdown
    .replace(/(`+)([\s\S]*?[^`])\1(?!`)/g, (_, _ticks: string, words: string) => keep(words))
    .replace(/\\([!-/:-@[-`{-~])/g, (_, mark: string) => keep(mark))
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/<((?:https?:\/\/|mailto:)[^>\s]+)>/gi, (_, address: string) => keep(address))
    .replace(/\[([^\]]*)\]\(\s*<?[^)\s>]*>?(?:\s+["'][^)]*["'])?\s*\)/g, '$1')
    .replace(/\bhttps?:\/\/[^\s<>]+/gi, keep)
    .replace(/(\*\*|__|~~)(?=\S)([\s\S]*?\S)\1/g, '$2')
    .replace(/(^|[^\w*])\*(?=\S)([^*]*?\S)\*(?![\w*])/g, '$1$2')
    .replace(/(^|[^\w_])_(?=\S)([^_]*?\S)_(?![\w_])/g, '$1$2')
    .replace(/\uE000(\d+)\uE001/g, (_, index: string) => kept[Number(index)])
    .trim()
}
