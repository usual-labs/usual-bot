/** A grouped `Form` section with no header, as SwiftUI's `Section { }`: Settings' rows, framed. */
import type { ReactNode } from 'react'

export function PlainSection({ footer, label, children }: { footer?: ReactNode; label?: string; children: ReactNode }) {
  return (
    <section aria-label={label} className="flex flex-col gap-1.5">
      <div className="flex flex-col divide-y divide-border rounded-xl border border-border bg-surface">{children}</div>
      {footer && <div className="px-1 text-[12px] leading-snug text-secondary-ink">{footer}</div>}
    </section>
  )
}
