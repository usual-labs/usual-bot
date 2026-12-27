/**
 * Port of UsualUI/Thread/Bubbles.swift's `cardSurface` and `cardButton`: a card in a conversation,
 * as wide as a message is, so its buttons keep their own look; no shadow, as it doesn't float.
 */
import type { LucideIcon } from 'lucide-react'
import type { ComponentProps, ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export function CardSurface({ label, className, children }: { label?: string; className?: string; children: ReactNode }) {
  return (
    // On a wide page an outline the column's width, as the Bot's words have no bubble there. On a phone the bubbles' grey, short of the right edge as the Bot's messages are.
    <section
      aria-label={label}
      className={cn('card-settle bot-side flex w-full flex-col gap-2.5 rounded-card p-4 max-[699.98px]:max-w-(--bubble-max) max-[699.98px]:bg-bubble min-[700px]:border min-[700px]:border-border', className)}
    >
      {children}
    </section>
  )
}

/** The card's heading: an icon in the needs-you colour, then what the Bot wants. */
export function CardTitle({ icon: Icon, children, tinted = true }: { icon: LucideIcon; children: ReactNode; tinted?: boolean }) {
  return (
    <h3 className="flex items-start gap-2 text-[13.5px] font-medium text-ink">
      <Icon className={cn('mt-0.5 size-4 shrink-0', tinted ? 'text-needs-you-ink' : 'text-secondary-ink')} aria-hidden="true" />
      <span className="min-w-0">{children}</span>
    </h3>
  )
}

/** Words the gateway gave, as they are: never read as Markdown or links. */
export function CardCode({ children }: { children: ReactNode }) {
  return <p className="rounded-[10px] bg-code-fill px-3 py-2.5 font-mono text-[13px] break-words whitespace-pre-wrap text-ink select-text">{children}</p>
}

export function CardNote({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn('text-[13px] text-secondary-ink', className)}>{children}</p>
}

/** A card's button: bordered, or filled in ink for what the card expects you to choose. */
export function CardButton({ prominent = false, fill = false, className, ...props }: ComponentProps<typeof Button> & { prominent?: boolean; fill?: boolean }) {
  return <Button type="button" variant={prominent ? 'default' : 'outline'} className={cn('h-9 rounded-full px-4 text-[13px]', fill && 'w-full', className)} {...props} />
}

/** Skip and Send at the trailing end. */
export function CardActions({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center justify-end gap-2 pt-1">{children}</div>
}
