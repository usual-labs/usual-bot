/**
 * What the message box does around its text: grows with it, takes the keyboard, takes back given text and
 * pasted files.
 */
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { takeKeyboard } from '@/components/takeKeyboard'
import { type AttachmentIntake, pastedFiles, takeIn } from '@/features/composer/attachments'
import { usesTouch } from '@/features/composer/keys'
import { isEditable } from '@/features/shell/useShortcuts'

type Field = RefObject<HTMLTextAreaElement | null>

/** Up to eight lines, then a scroll bar. */
const maxLines = 8
/** The larger editor is offered from five laid-out lines, wrapping counted. */
export const expandsAfterLines = 4

/** Lines from the field's laid-out height, so a wrapped line counts as its own. */
export function laidOutLines(height: number, lineHeight: number): number {
  return lineHeight > 0 && height > 0 ? Math.max(1, Math.round(height / lineHeight)) : 1
}

/** Grows the field with its text. Gives how many lines it has, and whether it has wrapped since it was last empty. */
export function useGrowingField(field: Field, text: string, sizes: { lineHeight: number; padding: number }, layout: string): { lines: number; wrapped: boolean } {
  const { lineHeight, padding } = sizes
  const [lines, setLines] = useState(1)
  // Kept until the box empties: the wider field would otherwise unwrap the text and close the box again.
  const [wrapped, setWrapped] = useState(false)
  useLayoutEffect(() => {
    const element = field.current
    if (!element) return
    element.style.height = 'auto'
    const full = element.scrollHeight
    element.style.height = `${Math.min(full, maxLines * lineHeight + padding * 2)}px`
    const count = text === '' ? 1 : laidOutLines(full - padding * 2, lineHeight)
    setLines(count)
    if (text === '') setWrapped(false)
    else if (count > 1) setWrapped(true)
  }, [field, text, lineHeight, padding, layout])
  return { lines, wrapped }
}

/**
 * Opening a chat is for typing in it; on a phone that would raise the keyboard. A chat opened from
 * the sidebar's rows leaves focus there, so ↑/↓ goes on moving through the chats; typing still
 * lands here (the shell's useTypingFocus). Replying, adding words you selected, or
 * Edit is for typing on.
 */
export function useBoxFocus(field: Field, options: { phone: boolean; conversation: string; quoteCount: number; focusRequests: number; cursorToEnd: () => void }) {
  const { phone, conversation, quoteCount, focusRequests, cursorToEnd } = options
  useEffect(() => {
    if (phone || usesTouch()) return
    if (document.activeElement instanceof Element && document.activeElement.closest('[data-contact-id]')) return
    // The chat beside it is the one you opened; a side chat's box asks when it's what you wanted.
    if (field.current?.closest('[data-typing-area]')) return
    field.current?.focus({ preventScroll: true })
  }, [field, phone, conversation])
  const previousQuotes = useRef(quoteCount)
  useEffect(() => {
    if (quoteCount > previousQuotes.current) takeKeyboard(() => field.current?.focus())
    previousQuotes.current = quoteCount
  }, [field, quoteCount])
  useEffect(() => {
    if (focusRequests <= 0) return
    takeKeyboard(() => {
      cursorToEnd()
      field.current?.focus()
    })
    // Only when something asks.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusRequests])
}

export interface Prefill {
  text: string | null
  take: () => void
  ahead: boolean
}

/**
 * Text given back: ahead of anything typed since, so neither is lost; an edit starts from it alone.
 * Taking it changes nothing the page watches, so the same words given twice still arrive: each
 * render's `prefill` is taken at most once.
 */
export function usePrefill(field: Field, prefill: Prefill | null | undefined, text: string, replaceText: (text: string) => void) {
  const taken = useRef<Prefill | null>(null)
  useEffect(() => {
    if (!prefill || prefill.text === null || taken.current === prefill) return
    taken.current = prefill
    const given = prefill.text
    prefill.take()
    replaceText(text.trim() === '' || !prefill.ahead ? given : given + '\n\n' + text)
    field.current?.focus()
  })
}

/** ⌘V of a copied file or picture attaches it, in the box or while nothing else takes typing. */
export function usePastedFiles(field: Field, take: ((intake: AttachmentIntake) => void) | undefined, limit?: number) {
  const latest = useRef(take)
  useLayoutEffect(() => {
    latest.current = take
  })
  const canAttach = !!take
  useEffect(() => {
    if (!canAttach) return
    const listener = (event: ClipboardEvent) => {
      if (event.defaultPrevented || !event.clipboardData) return
      // The larger editor takes them as the box does.
      const inEditor = event.target instanceof Element && event.target.closest('[data-draft-editor]') !== null
      if (event.target !== field.current && !inEditor && isEditable(event.target)) return
      const files = pastedFiles(event.clipboardData)
      if (!files) return
      event.preventDefault()
      // To the box it was pasted in, wherever you are once it's read.
      const taking = latest.current
      void takeIn(files, { pasted: true, limit }).then((intake) => taking?.(intake))
      if (!inEditor) field.current?.focus()
    }
    window.addEventListener('paste', listener)
    return () => window.removeEventListener('paste', listener)
  }, [canAttach, field, limit])
}
