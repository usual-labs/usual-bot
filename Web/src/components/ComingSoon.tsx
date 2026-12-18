/** What a part of the app that isn't built yet shows in its place. */
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

export function ComingSoon({ title, children, className }: { title: string; children?: ReactNode; className?: string }) {
  return (
    <div className={cn('grid h-full min-h-32 place-items-center p-6 text-center', className)}>
      <div className="max-w-sm">
        <p className="text-[14px] font-medium text-ink">{title}</p>
        <p className="mt-1 text-[13px] text-secondary-ink">{children ?? 'Coming soon to Usual Bot for the web.'}</p>
      </div>
    </div>
  )
}
