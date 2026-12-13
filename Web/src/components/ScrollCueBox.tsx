/** A scrolling box in a frame that fades its edge where it holds more (`useScrollCue`). */
import { type ComponentProps, type CSSProperties, useRef } from 'react'
import { cn } from '@/lib/utils'
import { useScrollCue } from '@/lib/scrollCue'

export function ScrollCueBox({
  axis = 'y',
  frameClassName,
  cueColor = 'var(--pane)',
  ...props
}: Omit<ComponentProps<'div'>, 'ref'> & {
  axis?: 'x' | 'y'
  /** The frame's own layout, such as `min-h-0 flex-1` where the box fills a column. */
  frameClassName?: string
  /** What's behind the box, which the fade goes to. */
  cueColor?: string
}) {
  const box = useRef<HTMLDivElement>(null)
  useScrollCue(box, axis)
  return (
    <div className={cn(axis === 'x' ? 'scroll-cue-x' : 'scroll-cue-y', frameClassName)} style={{ '--cue-bg': cueColor } as CSSProperties}>
      <div ref={box} {...props} />
    </div>
  )
}
