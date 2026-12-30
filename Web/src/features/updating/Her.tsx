/** The app's face at work on an update, in her circle. Decoration: the words beside her say it all. */
import { mount, type Scene } from '@artwork/updating/figure.js'
import { useEffect, useRef } from 'react'
import { cn } from '@/lib/utils'

/** `from`: what she was doing before, `at` seconds in, when she was drawn somewhere else then. */
export function Her({ scene, size, from, className }: { scene: Scene; size: number; from?: { scene: Scene; at: number }; className?: string }) {
  const host = useRef<HTMLDivElement>(null)
  const her = useRef<ReturnType<typeof mount> | null>(null)
  const first = useRef(from ?? { scene, at: 0 })
  useEffect(() => {
    const drawn = mount(host.current!, first.current.scene, first.current.at)
    her.current = drawn
    return () => drawn.stop()
  }, [])
  useEffect(() => her.current?.to(scene), [scene])
  return <div ref={host} aria-hidden="true" className={cn('shrink-0 overflow-hidden rounded-full bg-bubble dark:bg-white', className)} style={{ width: size, height: size }} />
}
