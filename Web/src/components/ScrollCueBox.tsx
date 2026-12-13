/** A scrolling box whose edge fades where it holds more (`useScrollCue`). */
import { type ComponentProps, useRef } from 'react'
import { cn } from '@/lib/utils'
import { useScrollCue } from '@/lib/scrollCue'

export function ScrollCueBox({ axis = 'y', className, ...props }: Omit<ComponentProps<'div'>, 'ref'> & { axis?: 'x' | 'y' }) {
  const box = useRef<HTMLDivElement>(null)
  useScrollCue(box, axis)
  return <div ref={box} className={cn(axis === 'x' ? 'scroll-cue-x' : 'scroll-cue-y', className)} {...props} />
}
