/**
 * SwiftUI's `ViewThatFits` for a line of words: shows the first of `options` (longest first) that
 * fits whole, and cuts the last at its end when none does. The longest one, unseen, gives the line
 * its width, so it takes the room it's given and no more.
 */
import { useLayoutEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'

export function FirstThatFits({ options, className }: { options: string[]; className?: string }) {
  const box = useRef<HTMLSpanElement>(null)
  const [shown, setShown] = useState(0)
  const key = options.join('\n')
  useLayoutEffect(() => {
    const element = box.current
    if (!element) return
    const choose = () => {
      const room = element.getBoundingClientRect().width
      const widths = [...element.querySelectorAll<HTMLElement>('[data-option]')].map((option) => option.getBoundingClientRect().width)
      const first = widths.findIndex((width) => width <= room + 0.5)
      setShown(first < 0 ? widths.length - 1 : first)
    }
    choose()
    const observer = new ResizeObserver(choose)
    observer.observe(element)
    return () => observer.disconnect()
  }, [key])
  return (
    <span ref={box} className={cn('relative block min-w-0 overflow-hidden whitespace-nowrap', className)}>
      <span aria-hidden="true" className="invisible flex h-0 flex-col items-start">
        {options.map((option) => (
          <span key={option} data-option>
            {option}
          </span>
        ))}
      </span>
      <span className="block truncate">{options[Math.min(shown, options.length - 1)]}</span>
    </span>
  )
}
