import { LoaderCircle, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/** What a tab says in the middle, in place of what it would show. `children`: its buttons. */
export function TabNote({ icon: Icon, spins = false, title, text, children }: { icon: LucideIcon; spins?: boolean; title?: string; text?: string; children?: ReactNode }) {
  return (
    <div role="status" className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-pane px-10 text-center">
      <Icon aria-hidden="true" className={cn('size-7 text-secondary-ink', spins && 'animate-spin')} strokeWidth={1.6} />
      {title !== undefined && <h3 className="m-0 mt-1 text-[16px] font-semibold text-ink">{title}</h3>}
      {text !== undefined && <p className="m-0 max-w-[340px] text-[13.5px] text-pretty text-secondary-ink">{text}</p>}
      {children && <div className="mt-2.5 flex flex-wrap justify-center gap-2">{children}</div>}
    </div>
  )
}

/** While it loads, once that takes long enough to see. */
export function TabLoading({ name }: { name: string }) {
  return (
    <div role="status" aria-label={`Loading ${name}`} className="late-in flex h-full items-center justify-center">
      <LoaderCircle aria-hidden="true" className="size-4 animate-spin text-secondary-ink" />
    </div>
  )
}
