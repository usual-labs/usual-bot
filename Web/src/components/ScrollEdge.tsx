/**
 * Where a list or a chat leaves the screen under what floats over it: its words blur more and more and fade into
 * the page behind (`--edge`, the pane's colour unless it's set), instead of being cut at a line. It sits over what
 * scrolls and under what floats, and lets clicks through. Both are in a `[data-edges]`, watched by `scrollEdges.ts`.
 */
import '@/components/scrollEdge.css'
import { cn } from '@/lib/utils'

/**
 * `side`: the edge the words leave by, where they're gone. Three optional CSS variables: `--fade`, how much of it
 * they take to get there; `--dim`, how much the page covers them there, 1 for wholly; `--blur`, how much they blur.
 */
export function ScrollEdge({ side, className }: { side: 'top' | 'bottom'; className?: string }) {
  return (
    <div aria-hidden="true" data-side={side} className={cn('scroll-edge', className)}>
      <i />
      <i />
    </div>
  )
}
