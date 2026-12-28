/**
 * Port of UsualUI/Thread/LoadEarlierMessagesButton.swift: at the top of what's built, a hairline
 * across the column with a small pill in its middle. The pressable row is taller than the pill.
 */
import { ArrowUp, LoaderCircle, RotateCw } from 'lucide-react'
import { cn } from '@/lib/utils'

export function LoadEarlier({ loading, failed = false, onLoad }: { loading: boolean; failed?: boolean; onLoad: () => void }) {
  return (
    <div className="flex w-full items-center gap-2">
      <span aria-hidden="true" className="h-px flex-1 bg-border" />
      <button
        type="button"
        aria-label={loading ? 'Loading earlier messages' : failed ? 'Couldn’t load earlier messages. Try again' : 'Load earlier messages'}
        aria-disabled={loading}
        onClick={() => !loading && onLoad()}
        className="group/earlier flex h-7 cursor-pointer items-center rounded-full outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-disabled:cursor-default phone:h-11"
      >
        {/* Resting and loading share one width: both labels stay in the layout. */}
        <span className="grid h-[22px] items-center rounded-full border border-border bg-bubble px-3 text-[11px] font-semibold text-ink group-hover/earlier:bg-selection group-active/earlier:opacity-55 phone:h-[30px] phone:text-[13px]">
          <span className={cn('col-start-1 row-start-1 flex items-center justify-center gap-1.5', loading && 'invisible')}>
            {failed ? <RotateCw className="size-3" strokeWidth={2.5} aria-hidden="true" /> : <ArrowUp className="size-3" strokeWidth={2.5} aria-hidden="true" />}
            {failed ? 'Couldn’t load them. Try again' : 'Load earlier messages'}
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
