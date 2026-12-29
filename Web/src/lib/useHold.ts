import { type MouseEvent, type PointerEvent, useEffect, useRef } from 'react'

const holdMs = 500
/** How far the pointer may drift and still be holding. */
const drift = 6

/**
 * Handlers for an element that does something else when the mouse is held down on it: `onHold` runs while it's
 * still down, and letting go isn't a click. Nothing with `null`. A finger's long press is left alone: it opens menus.
 */
export function useHold(onHold: (() => void) | null) {
  const press = useRef<{ x: number; y: number; timer: ReturnType<typeof setTimeout> } | null>(null)
  const wasHeld = useRef(false)
  const stop = () => {
    if (press.current) clearTimeout(press.current.timer)
    press.current = null
  }
  useEffect(() => stop, [])
  return {
    onPointerDown: (event: PointerEvent) => {
      stop()
      wasHeld.current = false
      // Control-click is a right-click.
      if (!onHold || event.button !== 0 || event.ctrlKey || event.pointerType === 'touch') return
      const timer = setTimeout(() => {
        press.current = null
        wasHeld.current = true
        onHold()
      }, holdMs)
      press.current = { x: event.clientX, y: event.clientY, timer }
    },
    onPointerMove: (event: PointerEvent) => {
      if (press.current && Math.hypot(event.clientX - press.current.x, event.clientY - press.current.y) > drift) stop()
    },
    onPointerUp: stop,
    onPointerLeave: stop,
    onPointerCancel: stop,
    onClickCapture: (event: MouseEvent) => {
      if (!wasHeld.current) return
      wasHeld.current = false
      event.preventDefault()
      event.stopPropagation()
    }
  }
}
