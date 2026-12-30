/**
 * Drop files anywhere on the chat to attach them, with a dashed outline while they're over it. The chat is
 * the `main` element the box sits in (the shell's chat area), or a side chat's tab, so dropping on the sidebar
 * or the rest of the side pane does nothing.
 */
import { useEffect, useRef, useState } from 'react'
import { type AttachmentIntake, carriesFiles, droppedFiles, takeIn } from '@/features/composer/attachments'

export function ChatDropZone({ enabled, limit, onDrop }: { enabled: boolean; limit?: number; onDrop: (intake: AttachmentIntake) => void }) {
  const anchor = useRef<HTMLSpanElement>(null)
  const [area, setArea] = useState<DOMRect | null>(null)
  const latest = useRef(onDrop)
  useEffect(() => {
    latest.current = onDrop
  })
  useEffect(() => {
    const chat = anchor.current?.closest<HTMLElement>('[data-chat-area], main')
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
      const { files, folders } = droppedFiles(event.dataTransfer)
      // To the chat it was dropped on, wherever you are once it's read.
      const taking = latest.current
      if (files.length + folders.length > 0) void takeIn(files, { folders, limit }).then((intake) => taking(intake))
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
  }, [enabled, limit])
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
