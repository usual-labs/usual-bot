/**
 * Every profile sheet's frame. A dialog with its title, a Back button where there's somewhere to go back
 * to, Cancel, and the main action (Create, Add, Save, Done or Delete) at the bottom right. A destructive
 * action is red and never the default, so Return can't press it. `busy` names what's under way, such as
 * "Creating…", and keeps the sheet open until it's done.
 */
import { ChevronLeft, LoaderCircle } from 'lucide-react'
import { type ReactNode, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'

export interface SheetAction {
  title: string
  destructive?: boolean
  /** Off until the form is filled in. */
  enabled?: boolean
  /** Return presses it. Off where pressing it by accident would lose something. */
  isDefault?: boolean
  perform: () => void
}

export interface SheetBack {
  /** What a screen reader says for Back, naming where it goes. */
  label: string
  perform: () => void
}

export function SheetForm({
  open = true,
  title,
  description,
  back,
  cancel,
  action,
  busy,
  extra,
  leading,
  accessory,
  wide = false,
  children
}: {
  open?: boolean
  title: string
  /** Said by screen readers when the sheet opens; shown when `showDescription`. */
  description?: string
  back?: SheetBack | null
  /** Absent leaves Cancel out, for a sheet whose action only closes it (Done). Closing it another way (Esc, outside) calls it, or the action. */
  cancel?: (() => void) | null
  action?: SheetAction | null
  busy?: string | null
  /** At the bottom left: a secondary action such as Remove. */
  extra?: ReactNode
  /** Before the title: whose it is, as a picture. */
  leading?: ReactNode
  /** At the title's end: a switch for what the sheet is about. */
  accessory?: ReactNode
  wide?: boolean
  children: ReactNode
}) {
  useFocusReturn()
  const close = () => {
    if (busy) return
    if (cancel) cancel()
    else if (back) back.perform()
    else if (action) action.perform()
  }
  const onSubmit = (event: React.FormEvent) => {
    event.preventDefault()
    if (action && action.isDefault !== false && action.enabled !== false && !busy && !action.destructive) action.perform()
  }
  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent
        showCloseButton={false}
        className={cn(
          'flex max-h-[min(640px,calc(100dvh-2rem))] flex-col gap-0 overflow-hidden rounded-card bg-floating p-0 shadow-float',
          wide ? 'sm:max-w-lg' : 'sm:max-w-[460px]'
        )}
        onEscapeKeyDown={(event) => {
          // Esc goes back a page before it closes the sheet.
          if (back) {
            event.preventDefault()
            back.perform()
          } else if (busy) event.preventDefault()
        }}
        onInteractOutside={(event) => busy && event.preventDefault()}
      >
        <form onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col">
          <header className="flex items-center gap-2 border-b border-border px-5 py-3.5">
            {back && (
              <Button type="button" variant="ghost" size="icon-sm" className="-ml-2" aria-label={back.label} onClick={back.perform} disabled={!!busy}>
                <ChevronLeft aria-hidden="true" />
              </Button>
            )}
            {leading}
            <DialogTitle className="min-w-0 flex-1 truncate text-[15px] font-semibold text-ink">{title}</DialogTitle>
            <DialogDescription className="sr-only">{description ?? title}</DialogDescription>
            {accessory}
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
            <fieldset disabled={!!busy} className="m-0 flex min-w-0 flex-col gap-5 border-0 p-0">
              {children}
            </fieldset>
          </div>
          {(cancel || action || extra || busy) && (
            <footer className="flex flex-wrap items-center gap-2 border-t border-border px-5 py-3">
              {extra}
              <span className="flex-1" />
              {busy && (
                <span className="flex items-center gap-1.5 text-[12.5px] text-secondary-ink" role="status">
                  <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" />
                  {busy}
                </span>
              )}
              {cancel && (
                <Button type="button" variant="outline" size="sm" onClick={cancel} disabled={!!busy}>
                  Cancel
                </Button>
              )}
              {action && (
                <Button
                  type={action.isDefault === false || action.destructive ? 'button' : 'submit'}
                  variant={action.destructive ? 'destructive' : 'default'}
                  size="sm"
                  disabled={action.enabled === false || !!busy}
                  onClick={action.isDefault === false || action.destructive ? action.perform : undefined}
                >
                  {action.title}
                </Button>
              )}
            </footer>
          )}
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** A group of fields in a sheet, with an optional heading above and note below. */
export function SheetSection({ title, footer, children, className }: { title?: ReactNode; footer?: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <section className={cn('flex flex-col gap-2', className)}>
      {title && <h3 className="text-[12.5px] font-medium text-secondary-ink">{title}</h3>}
      {children}
      {footer && <div className="text-[12px] text-secondary-ink">{footer}</div>}
    </section>
  )
}

/**
 * Sheets are drawn open and taken away to close, so Radix never runs its own return of focus and a
 * keyboard user lands on the page's top. This puts focus back on what opened the sheet, if it's still there.
 */
function useFocusReturn() {
  const [opener] = useState(() => (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement ? document.activeElement : null))
  useEffect(
    () => () => {
      // After Radix's own clean-up, which leaves focus on the body.
      setTimeout(() => {
        const focused = document.activeElement
        if (opener?.isConnected && (!focused || focused === document.body)) opener.focus()
      }, 0)
    },
    [opener]
  )
}
