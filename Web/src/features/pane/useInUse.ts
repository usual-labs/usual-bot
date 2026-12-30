/** Whether you're working in the side pane rather than the chat: your last click or focus was in it. ⌘W then closes its tab, not the window. */
import { type RefObject, useEffect, useState } from 'react'

export function useInUse(frame: RefObject<HTMLElement | null>, isOpen: boolean) {
  const [inUse, setInUse] = useState(false)
  useEffect(() => {
    if (!isOpen) return setInUse(false)
    const look = (event: Event) => setInUse(frame.current?.contains(event.target as Node) === true)
    // A PDF is a page of its own, and a click in it reaches this one only as the focus leaving.
    const left = () => document.activeElement instanceof HTMLIFrameElement && frame.current?.contains(document.activeElement) && setInUse(true)
    document.addEventListener('pointerdown', look, true)
    document.addEventListener('focusin', look, true)
    window.addEventListener('blur', left)
    return () => {
      document.removeEventListener('pointerdown', look, true)
      document.removeEventListener('focusin', look, true)
      window.removeEventListener('blur', left)
    }
  }, [frame, isOpen])
  // A tab's menus are drawn elsewhere on the page, but React passes their events up here.
  const mine = () => setInUse(true)
  return { inUse, mine: { onPointerDownCapture: mine, onFocusCapture: mine } }
}
