/**
 * Dragging a tab, as in Chrome: along the strip it takes the place it's over, and let go away from the strip
 * it opens in a window of its own. The pointer is captured, so it's followed outside the window too.
 */
import { type PointerEvent, useRef, useState } from 'react'

/** This far off the strip, letting go opens a window. */
const outBy = 40
/** Less than this is a click. */
const startsAt = 5

export interface TabDrag {
  key: string
  /** Off the strip: where the pointer is, for the label that follows it. */
  out: { x: number; y: number } | null
}

export function useTabDrag({ move, open }: { move: (key: string, place: number) => void; open: (key: string) => void }) {
  const [drag, setDrag] = useState<TabDrag | null>(null)
  const from = useRef<{ key: string; x: number; y: number; moves: boolean } | null>(null)
  const end = () => {
    from.current = null
    setDrag(null)
  }
  const handlers = (key: string) => ({
    onPointerDown(event: PointerEvent<HTMLElement>) {
      if (event.button !== 0) return
      from.current = { key, x: event.clientX, y: event.clientY, moves: false }
      event.currentTarget.setPointerCapture(event.pointerId)
    },
    onPointerMove(event: PointerEvent<HTMLElement>) {
      const start = from.current
      if (start?.key !== key) return
      const { clientX: x, clientY: y } = event
      if (!start.moves && Math.hypot(x - start.x, y - start.y) < startsAt) return
      start.moves = true
      const strip = event.currentTarget.closest('[role=tablist]')
      if (!strip) return
      const edge = strip.getBoundingClientRect()
      const isOut = x < edge.left - outBy || x > edge.right + outBy || y < edge.top - outBy || y > edge.bottom + outBy
      setDrag({ key, out: isOut ? { x, y } : null })
      if (isOut) return
      // Its place is after every other tab whose middle the pointer has passed.
      const others = [...strip.querySelectorAll<HTMLElement>('[data-tab]')].filter((tab) => tab.dataset.tab !== key)
      move(key, others.filter((tab) => tab.getBoundingClientRect().left + tab.offsetWidth / 2 < x).length)
    },
    onPointerUp() {
      const opens = drag?.key === key && drag.out !== null
      end()
      if (opens) open(key)
    },
    onPointerCancel: end
  })
  return { drag, handlers }
}
