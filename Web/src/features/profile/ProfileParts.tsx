/**
 * A profile page is a column of grouped cards, each under a small grey title with the page's main action
 * (New Routine, New App) as a bare icon at its end.
 */
import { ChevronRight, LoaderCircle, type LucideIcon } from 'lucide-react'
import { type ReactNode, useId, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'

/** A page of the profile: its cards, one under another. */
export function ProfileForm({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('flex flex-col gap-5 px-4 pt-2 pb-8', className)}>{children}</div>
}

/** A card of rows under a title, with a note below. */
export function ProfileSection({
  title,
  action,
  footer,
  children,
  plain = false
}: {
  title?: string
  /** The page's main action, as a bare icon: `SectionAction`. */
  action?: ReactNode
  footer?: ReactNode
  children?: ReactNode
  /** No card around the rows, for a header that sits on the page. */
  plain?: boolean
}) {
  const id = useId()
  return (
    <section aria-labelledby={title ? id : undefined} data-settings-section={title} className="settings-section flex scroll-mt-14 flex-col gap-1.5">
      {(title || action) && (
        <div className="flex min-h-7 items-center gap-2 px-1">
          {title && (
            <h3 id={id} className="flex-1 text-[13px] font-normal text-secondary-ink">
              {title}
            </h3>
          )}
          {action}
        </div>
      )}
      {children !== undefined && children !== null && children !== false && (
        <div className={cn(plain ? '' : 'flex flex-col divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface')}>{children}</div>
      )}
      {footer && <div className="px-1 text-[12px] leading-snug text-secondary-ink">{footer}</div>}
    </section>
  )
}

/** A section's main action as a bare icon, named by its tooltip and for screen readers. */
export function SectionAction({ label, tip = label, icon: Icon, onClick, disabled }: { label: string; tip?: string; icon: LucideIcon; onClick: () => void; disabled?: boolean }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button type="button" variant="ghost" size="icon-xs" className="text-secondary-ink" aria-label={label} onClick={onClick} disabled={disabled}>
          <Icon aria-hidden="true" className="size-4" />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{tip}</TooltipContent>
    </Tooltip>
  )
}

/** One row inside a section's card. */
export function ProfileRow({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('flex min-h-11 items-center gap-3 px-3.5 py-2.5 text-[14px] text-ink', className)}>{children}</div>
}

/** Words in a card, such as "No routines yet." */
export function ProfileNote({ children, tone = 'secondary' }: { children: ReactNode; tone?: 'secondary' | 'danger' | 'ink' }) {
  return (
    <p
      className={cn('px-3.5 py-2.5 text-[13.5px] leading-snug', tone === 'danger' ? 'text-danger' : tone === 'ink' ? 'text-ink' : 'text-secondary-ink')}
      role={tone === 'danger' ? 'alert' : undefined}
    >
      {children}
    </p>
  )
}

/** A page's list while it loads. */
export function ProfileLoading({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="flex justify-center px-3.5 py-3" role="status" aria-label={label}>
      <LoaderCircle className="size-4 animate-spin text-secondary-ink" aria-hidden="true" />
    </div>
  )
}

/** Why a page's list didn't load, and Try Again. */
export function ProfileFailure({ message, retry }: { message: string; retry: () => Promise<void> | void }) {
  const [trying, setTrying] = useState(false)
  return (
    <div className="flex flex-col items-start gap-2 px-3.5 py-3">
      <p className="text-[13.5px] text-secondary-ink">{message}</p>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={trying}
        onClick={async () => {
          setTrying(true)
          try {
            await retry()
          } finally {
            setTrying(false)
          }
        }}
      >
        Try Again
      </Button>
    </div>
  )
}

/**
 * Opens what a row with a switch is about. The words beside it do nothing, as the row has two things to click.
 * No tooltip: focus comes back here when the sheet closes, and a tooltip would take the next Esc.
 */
export function RowOpener({ label, hint, onOpen }: { label: string; hint: string; onOpen: () => void }) {
  return (
    <button
      type="button"
      aria-label={`Open ${label}`}
      aria-description={hint}
      onClick={onOpen}
      className="grid size-7 shrink-0 place-items-center rounded-full text-secondary-ink outline-none hover-fill hover:text-ink focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      <ChevronRight className="size-4" aria-hidden="true" />
    </button>
  )
}

/** A switch labelled for screen readers, beside a row that says what it is. */
export function RowSwitch({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange: (on: boolean) => void; disabled?: boolean }) {
  return <Switch aria-label={label} checked={checked} onCheckedChange={onChange} disabled={disabled} className="shrink-0" />
}

/** A labelled fact, such as When or Results in a routine. */
export function Fact({ label, children, tone = 'ink' }: { label: string; children: ReactNode; tone?: 'ink' | 'danger' }) {
  return (
    <div className={cn('flex flex-col gap-0.5', tone === 'danger' ? 'text-danger' : '')}>
      <span className={cn('text-[12px] font-semibold', tone === 'danger' ? '' : 'text-secondary-ink')}>{label}</span>
      <span className={cn('text-[14px] break-words whitespace-pre-wrap select-text', tone === 'danger' ? '' : 'text-ink')}>{children}</span>
    </div>
  )
}

/** "This gateway uses plain http": a key or token would cross the network readable, so it asks each time. */
export function UnencryptedConsent({ allowed, onChange }: { allowed: boolean; onChange: (allowed: boolean) => void }) {
  const id = useId()
  return (
    <div className="flex flex-col gap-2 rounded-[10px] bg-needs-you-fill p-2.5 text-[12.5px] text-needs-you-ink">
      <p>Plain http, so others on the network could read this. Safe only inside a tunnel like Tailscale.</p>
      <div className="flex items-center justify-between gap-3 text-[13px] text-ink">
        <span id={id}>Send it anyway</span>
        <Switch aria-labelledby={id} checked={allowed} onCheckedChange={onChange} />
      </div>
    </div>
  )
}

/** "In 19 hours" from a time, for a line that starts with it. */
export function relativeTime(time: number, now = Date.now(), capitalised = true): string {
  const seconds = Math.round((time - now) / 1000)
  const format = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' })
  const units: Array<[Intl.RelativeTimeFormatUnit, number]> = [
    ['year', 31_536_000],
    ['month', 2_592_000],
    ['week', 604_800],
    ['day', 86_400],
    ['hour', 3600],
    ['minute', 60],
    ['second', 1]
  ]
  const [unit, size] = units.find(([, size]) => Math.abs(seconds) >= size) ?? ['second', 1]
  const words = format.format(Math.round(seconds / size), unit)
  return capitalised ? words.charAt(0).toUpperCase() + words.slice(1) : words
}

/** "6 Dec 2026, 09:00". */
export function dateAndTime(time: number): string {
  return new Date(time).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })
}
