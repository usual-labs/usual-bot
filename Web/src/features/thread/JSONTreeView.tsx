/**
 * Port of UsualUI/Thread/JSONTree.swift's `JSONTreeView`: a JSON code block as a tree, a row per key
 * or item, containers opening and closing with a click. Starts with the top two levels open.
 */
import { ChevronRight } from 'lucide-react'
import { useState } from 'react'
import { initiallyOpen, isContainer, jsonRows, type JSONNode, opener, summary } from '@/features/thread/jsonTree'
import { cn } from '@/lib/utils'

export function JSONTreeView({ root }: { root: JSONNode }) {
  const [open, setOpen] = useState(() => initiallyOpen(root))
  const toggle = (path: string) =>
    setOpen((current) => {
      const next = new Set(current)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return next
    })
  return (
    <div role="tree" aria-label="JSON" className="thin-scroll flex flex-col gap-0.5 overflow-x-auto px-3 pb-3 font-mono text-[12.5px] leading-[1.55]">
      {jsonRows(root, open).map((row) => {
        const container = isContainer(row.node)
        const isOpen = open.has(row.id)
        const words = (
          <>
            <ChevronRight aria-hidden="true" className={cn('size-3 shrink-0 self-center text-secondary-ink transition-transform', isOpen && 'rotate-90', !container && 'invisible')} />
            {row.label !== null && <span className="shrink-0 text-secondary-ink">{row.label}:</span>}
            <span className={cn('min-w-0 text-code-ink', container ? 'truncate' : 'line-clamp-4 break-all')}>{isOpen ? opener(row.node) : summary(row.node)}</span>
          </>
        )
        const style = { paddingLeft: row.depth * 14 }
        return container ? (
          <button
            key={row.id}
            type="button"
            role="treeitem"
            aria-expanded={isOpen}
            onClick={() => toggle(row.id)}
            style={style}
            className="flex min-w-0 cursor-pointer items-baseline gap-1 rounded-sm text-left outline-none hover:bg-selection/60 focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            {words}
          </button>
        ) : (
          <div key={row.id} role="treeitem" style={style} className="flex min-w-0 items-baseline gap-1 select-text">
            {words}
          </div>
        )
      })}
    </div>
  )
}
