/**
 * Port of `Reveal` and `RevealSlot` in UsualUI/Call/CallTrayParts.swift: what comes and goes above
 * something grows up out of it and fades, and what's over it moves by the same height. It keeps
 * what it last showed while it closes. Under Reduce Motion the room comes and goes in one step.
 */
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useReducedMotion } from '@/features/shell/navigation'
import { cn } from '@/lib/utils'

const closing = 250

export function Reveal({ children, className }: { children: ReactNode; className?: string }) {
  const shows = children !== null && children !== undefined && children !== false
  const still = useReducedMotion()
  const last = useRef<ReactNode>(null)
  if (shows) last.current = children
  const [held, setHeld] = useState(shows)
  /** Open a frame after it's on the page, so its height has something to grow from. */
  const [open, setOpen] = useState(shows)
  useLayoutEffect(() => {
    if (shows) setHeld(true)
  }, [shows])
  useEffect(() => {
    if (shows) {
      const frame = requestAnimationFrame(() => setOpen(true))
      return () => cancelAnimationFrame(frame)
    }
    setOpen(false)
    const timer = setTimeout(() => {
      last.current = null
      setHeld(false)
    }, closing)
    return () => clearTimeout(timer)
  }, [shows])
  if (!shows && (!held || still)) return null
  return (
    <div className={cn('grid transition-[grid-template-rows,opacity] duration-250 ease-out', open || still ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0', className)} inert={!shows}>
      <div className="flex min-h-0 flex-col justify-end overflow-hidden">{shows ? children : last.current}</div>
    </div>
  )
}
