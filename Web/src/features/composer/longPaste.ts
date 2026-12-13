/**
 * Port of `LongPaste` in UsualUI/Thread/PastedText.swift and the message box's long-paste parts of
 * UsualUI/Thread/MessageBox.swift (`pasteChanged`, `undoPaste`, `putBack`, `pastesGoAsText`).
 *
 * A long paste goes in as a file, and the box stays as it was. ⌘Z right after puts it back in the
 * box. A browser hands the paste over as an event, so there's no need for the Mac's diffing of the
 * box's text to find it.
 */
import { useRef } from 'react'
import { announce } from '@/components/announce'
import { pastedFiles } from '@/features/composer/attachments'
import type { Attachment } from '@/model/chat/attachment'
import { inlinePastes, isLongPaste, isPasted, pastedAttachment } from '@/model/chat/pastedText'

/** What ⌘Z needs to put a long paste back. */
interface Undo {
  attachmentId: string
  /** The box before the paste, as it's left once the paste is a file. */
  before: string
  /** The box with the paste in it. */
  after: string
}

interface LongPasteBox {
  text: string
  replaceText: (text: string) => void
  attachments: readonly Attachment[] | null
  add: (files: Attachment[]) => void
  remove: (attachment: Attachment) => void
  /** An edit sends text alone, and dictation writes to the box: a paste then stays in it. */
  takesPastes: boolean
  /** ⌘Z, or Ctrl+Z. */
  apple: boolean
}

/** Only long pastes wait in the box, and files can't go now (offline, or a reply running): they go as their text, which can wait in the outbox or steer the reply. */
export function pastesGoAsText(attachments: readonly Attachment[], isRunning: boolean, canSendFiles: boolean): boolean {
  return attachments.length > 0 && attachments.every((file) => isPasted(file.name)) && (isRunning || !canSendFiles)
}

/** The message with its long pastes after it, as text. */
export async function withPastes(message: string, pastes: readonly Attachment[]): Promise<string> {
  return inlinePastes(message, await Promise.all(pastes.map((paste) => paste.data.text())))
}

/** ⌘Z on a Mac, Ctrl+Z elsewhere, with nothing else held. */
function isUndoKey(event: KeyboardEvent, apple: boolean): boolean {
  if (event.key.toLowerCase() !== 'z' && event.code !== 'KeyZ') return false
  if (event.shiftKey || event.altKey) return false
  return apple ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey
}

export function useLongPaste(box: LongPasteBox) {
  const undo = useRef<Undo | null>(null)

  /** A long paste of text into the box: it goes as a file. Files and short text are left to the page. */
  const onPaste = (event: React.ClipboardEvent<HTMLTextAreaElement>) => {
    if (!box.attachments || !box.takesPastes || pastedFiles(event.clipboardData)) return
    const pasted = event.clipboardData.getData('text/plain')
    if (!isLongPaste(pasted)) return
    event.preventDefault()
    const field = event.currentTarget
    const after = box.text.slice(0, field.selectionStart) + pasted + box.text.slice(field.selectionEnd)
    const file = pastedAttachment(pasted)
    box.add([file])
    undo.current = { attachmentId: file.id, before: box.text, after }
    announce(`The long text you pasted is attached as a file. ${box.apple ? 'Command-Z' : 'Control-Z'} puts it back in the message.`)
  }

  /** ⌘Z right after a paste puts the text back in the box, while the box and the file are as the paste left them. */
  const takeUndo = (event: KeyboardEvent): boolean => {
    const waiting = undo.current
    if (!waiting || !isUndoKey(event, box.apple)) return false
    undo.current = null
    const file = box.attachments?.find((attachment) => attachment.id === waiting.attachmentId)
    if (!file || box.text !== waiting.before) return false
    box.remove(file)
    box.replaceText(waiting.after)
    return true
  }

  /** Anything typed since a paste ends its ⌘Z. */
  const forgetUndo = () => {
    undo.current = null
  }

  return { onPaste, takeUndo, forgetUndo }
}

/** The pasted text, as it may now read, back in the message after what's there. */
export function puttingBack(text: string, words: string): string {
  if (text.trim() === '') return words
  return text + (text.endsWith('\n') ? '' : '\n') + words
}
