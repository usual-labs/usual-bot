/**
 * Port of UsualUI/Thread/LoadEarlierMessagesButton.swift: at the top of what's built, a hairline
 * across the column with a small pill in its middle. The pressable row is taller than the pill.
 */
import { ArrowUp, LoaderCircle } from 'lucide-react'
import { cn } from '@/lib/utils'

export function LoadEarlier({ loading, onLoad }: { loading: boolean; onLoad: () => void }) {
  return (
    <div className="flex w-full items-center gap-2">
      <span aria-hidden="true" className="h-px flex-1 bg-border" />
      <button
        type="button"
        aria-label={loading ? 'Loading earlier messages' : 'Load earlier messages'}
        aria-disabled={loading}
        onClick={() => !loading && onLoad()}
        className="group/earlier flex h-7 cursor-pointer items-center rounded-full outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-disabled:cursor-default max-[699.98px]:h-11"
      >
        {/* Resting and loading share one width: both labels stay in the layout. */}
        <span className="grid h-[22px] items-center rounded-full border border-border bg-bubble px-3 text-[11px] font-semibold text-ink group-hover/earlier:bg-selection group-active/earlier:opacity-55 max-[699.98px]:h-[30px] max-[699.98px]:text-[13px]">
          <span className={cn('col-start-1 row-start-1 flex items-center justify-center gap-1.5', loading && 'invisible')}>
            <ArrowUp className="size-3" strokeWidth={2.5} aria-hidden="true" />
            Load earlier messages
          </span>
          <span className={cn('col-start-1 row-start-1 flex items-center justify-center gap-1.5', !loading && 'invisible')}>
            <LoaderCircle className={cn('size-3', loading && 'animate-spin')} aria-hidden="true" />
            Loading
          </span>
        </span>
      </button>
      <span aria-hidden="true" className="h-px flex-1 bg-border" />
    </div>
  )
}
