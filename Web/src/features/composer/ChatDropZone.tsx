/**
 * Port of ThreadPane.swift's `onDrop`: drop files anywhere on the chat to attach them, with a dashed
 * outline while they're over it. The chat is the `main` element the box sits in (the shell's chat
 * area), so dropping on the sidebar or a side panel does nothing.
 */
import { useEffect, useRef, useState } from 'react'
import { attachmentsFrom, carriesFiles, droppedFiles } from '@/features/composer/attachments'
import type { Attachment } from '@/model/chat/attachment'

export function ChatDropZone({ enabled, onDrop }: { enabled: boolean; onDrop: (files: Attachment[]) => void }) {
  const anchor = useRef<HTMLSpanElement>(null)
  const [area, setArea] = useState<DOMRect | null>(null)
  const latest = useRef(onDrop)
  useEffect(() => {
    latest.current = onDrop
  })
  useEffect(() => {
    const chat = anchor.current?.closest('main')
    if (!enabled || !chat) return
    // Entering a child leaves its parent: count, so the outline doesn't flicker.
    let depth = 0
    const enter = (event: DragEvent) => {
      if (!carriesFiles(event.dataTransfer)) return
      event.preventDefault()
      depth++
      setArea(chat.getBoundingClientRect())
    }
    const over = (event: DragEvent) => {
      if (!carriesFiles(event.dataTransfer)) return
      event.preventDefault()
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
    }
    const leave = (event: DragEvent) => {
      if (!carriesFiles(event.dataTransfer)) return
      depth = Math.max(0, depth - 1)
      if (depth === 0) setArea(null)
    }
    const drop = (event: DragEvent) => {
      if (!carriesFiles(event.dataTransfer) || !event.dataTransfer) return
      event.preventDefault()
      depth = 0
      setArea(null)
      const files = droppedFiles(event.dataTransfer)
      if (files.length) void attachmentsFrom(files).then((picked) => latest.current(picked))
    }
    chat.addEventListener('dragenter', enter)
    chat.addEventListener('dragover', over)
    chat.addEventListener('dragleave', leave)
    chat.addEventListener('drop', drop)
    return () => {
      chat.removeEventListener('dragenter', enter)
      chat.removeEventListener('dragover', over)
      chat.removeEventListener('dragleave', leave)
      chat.removeEventListener('drop', drop)
      setArea(null)
    }
  }, [enabled])
  return (
    <>
      <span ref={anchor} hidden />
      {area && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed z-40 rounded-[18px] border-2 border-dashed border-ink/35"
          style={{ left: area.left + 10, top: area.top + 10, width: area.width - 20, height: area.height - 20 }}
        />
      )}
    </>
  )
}
