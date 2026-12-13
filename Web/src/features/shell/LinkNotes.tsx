/**
 * Port of the shell's parts of UsualUI/Thread/LinkNotes.swift: `delayedLinkNote`, `LinkNoteLine`
 * and the phone list's `LinkPill`. What a bad network looks like: the chat stays readable, and the
 * link's state is said in small places, once it has held a moment, so a quick reconnect doesn't
 * flicker. The strip above the message box (`ConnectionNotice`) is the composer's.
 */
import { Loader2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { type LinkNote, linkNoteDelayMs, linkNoteText } from '@/gateway/linkStatus'
import { cn } from '@/lib/utils'

/** `note` once it has held for `linkNoteDelayMs`; `null` at once when it clears. */
export function useDelayedNote(note: LinkNote | null): LinkNote | null {
  const [shown, setShown] = useState<LinkNote | null>(null)
  const showing = shown !== null
  useEffect(() => {
    if (note === null) return setShown(null)
    // Already showing one: the next shows at once.
    if (showing) return setShown(note)
    const timer = setTimeout(() => setShown(note), linkNoteDelayMs)
    return () => clearTimeout(timer)
  }, [note, showing])
  // Cleared at once, not an effect later.
  return note === null ? null : shown
}

/** The line under a chat's name: a spinner while the link is coming back, then what's happening. */
export function LinkNoteLine({ note, className }: { note: LinkNote; className?: string }) {
  return (
    <span role="status" className={cn('flex items-center gap-1 text-[11px] leading-tight text-secondary-ink', className)}>
      {note !== 'noNetwork' && <Loader2 className="size-2.5 motion-safe:animate-spin" aria-hidden="true" />}
      {linkNoteText[note]}
    </span>
  )
}

/** The phone list's pill between its two buttons, "Connecting…" or "No network": tap for the connection in Settings. */
export function LinkPill({ note, onClick }: { note: LinkNote; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex h-9 cursor-pointer items-center gap-1.5 rounded-full bg-floating px-3.5 text-[13px] text-secondary-ink shadow-float outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      {note !== 'noNetwork' && <Loader2 className="size-3 motion-safe:animate-spin" aria-hidden="true" />}
      {linkNoteText[note]}
    </button>
  )
}
