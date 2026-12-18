/**
 * Port of HermesKit/Chat/ChatThread+Export.swift: a Bot Chat as Hermes renders it
 * (`session.export`, its `/save`), as Markdown, a web page or JSON, for this browser to download.
 * The gateway writes nothing. Bot Chats only, as on the Mac: a room has no session to export.
 */
import { errorWords } from '@/gateway/errors'
import { field, str } from '@/gateway/json'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import type { GatewayModel } from '@/model/gateway/GatewayModel'

export type ChatExportFormat = 'markdown' | 'html' | 'json'

export const chatExportFormats: readonly ChatExportFormat[] = ['markdown', 'html', 'json']

/** What `session.export` calls each, and the file's extension. */
const wire: Record<ChatExportFormat, string> = { markdown: 'md', html: 'html', json: 'json' }

export const exportMimeTypes: Record<ChatExportFormat, string> = {
  markdown: 'text/markdown;charset=utf-8',
  html: 'text/html;charset=utf-8',
  json: 'application/json;charset=utf-8'
}

export const exportWords = {
  unsupported: 'This gateway’s Hermes can’t export chats. Update Hermes on it to export.',
  unavailable: 'Connect to the gateway to export this chat.'
}

export interface ChatExport {
  format: ChatExportFormat
  content: string
}

/** A file name with the Bot's name and the day where you are, such as "Atlas chat 2026-12-08.md". */
export function exportFileName(format: ChatExportFormat, botName: string, date = new Date()): string {
  const day = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
  // A name can't hold the path separators.
  const name = botName.replace(/[/\\:]/g, '-')
  return `${name} chat ${day}.${wire[format]}`
}

/** Chats whose gateway answered that it has no `session.export`: Export isn't offered again. */
const unsupported = new WeakSet<ChatThread>()

/** Export can be offered: Hermes 0.22.7 and later have `session.export`. */
export function offersExport(model: GatewayModel, thread: ChatThread | null): thread is ChatThread {
  return thread !== null && (model.isDemo || !unsupported.has(thread))
}

/** Why Export can't run now, in words; `null` when it can. */
export function exportUnavailable(model: GatewayModel, thread: ChatThread): string | null {
  return model.isDemo || thread.sessionId !== null ? null : exportWords.unavailable
}

/** The chat rendered by Hermes as `format`. `hidingSecrets` asks Hermes to mask the keys, tokens and passwords it recognises, everywhere in the file (`redact`). */
export async function exportChat(model: GatewayModel, thread: ChatThread, format: ChatExportFormat, hidingSecrets: boolean): Promise<ChatExport> {
  if (model.isDemo) return demoExport(thread.state.items, format)
  const link = model.onlineLink
  const sessionId = thread.sessionId
  if (!link || sessionId === null) throw new Error(errorWords.disconnected)
  let result: unknown
  try {
    result = await link.request('session.export', { session_id: sessionId, format: wire[format], redact: hidingSecrets }, 60_000)
  } catch (error) {
    if ((error as { code?: unknown } | null)?.code === -32601) {
      unsupported.add(thread)
      throw new Error(exportWords.unsupported, { cause: error })
    }
    throw error
  }
  const content = str(field(result, 'content'))
  if (content === undefined) throw new Error(errorWords.invalidResponse)
  return { format, content }
}

/** The demo's stand-in for Hermes's renderers: the chat's own words, as each format. Its chats hold no secrets, so there's nothing to hide. */
export function demoExport(items: readonly TranscriptItem[], format: ChatExportFormat): ChatExport {
  const messages = items.flatMap((item) => {
    const content = item.content
    if (content.kind === 'user') return [{ role: 'user', text: content.text }]
    if (content.kind === 'assistant') return [{ role: 'assistant', text: content.text }]
    return []
  })
  const escape = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  const content =
    format === 'markdown'
      ? messages.map((message) => `## ${message.role === 'user' ? 'You' : 'Bot'}\n\n${message.text}`).join('\n\n')
      : format === 'html'
        ? `<!doctype html><meta charset="utf-8"><body>${messages.map((message) => `<h2>${message.role}</h2><pre>${escape(message.text)}</pre>`).join('')}</body>`
        : JSON.stringify({ messages: messages.map((message) => ({ role: message.role, content: message.text })) }, null, 2)
  return { format, content }
}
