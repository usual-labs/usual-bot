/** What Export Chat says, and the format it was last asked for. */
import { local } from '@/lib/storage'
import { type ChatExportFormat, chatExportFormats } from '@/model/chat/chatExport'

const formatKey = 'exportFormat'

export const formatTitles: Record<ChatExportFormat, string> = { markdown: 'Markdown', html: 'Web Page (HTML)', json: 'JSON' }
export const formatNotes: Record<ChatExportFormat, string> = {
  markdown: 'Plain text with headings, for notes apps and editors.',
  html: 'A page any browser opens.',
  json: 'Every message and tool call, for other apps to read.'
}

export function keptFormat(): ChatExportFormat {
  const kept = local.get(formatKey)
  return chatExportFormats.includes(kept as ChatExportFormat) ? (kept as ChatExportFormat) : 'markdown'
}

export function keepFormat(format: ChatExportFormat) {
  local.set(formatKey, format)
}

export function secretsNote(hides: boolean): string {
  return hides ? 'Hermes masks the keys, tokens and passwords it recognises. Read the file before you share it: it may miss some.' : 'The file has everything in the chat, keys and passwords included.'
}
