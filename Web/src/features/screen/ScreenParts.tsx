/**
 * Port of UsualUI/Screen/ScreenView.swift's and BrowserView.swift's shared parts.
 *
 * The shared parts of UsualUI/Screen/ScreenView.swift and BrowserView.swift: the bar's pill that
 * says who's in control or what the Bot is doing, the lines under it, and the dark overlays on the
 * picture (connecting, failed with Try Again, Watch).
 */
import { LoaderCircle, X } from 'lucide-react'
import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export type PillTone = 'danger' | 'needsYou' | 'online' | 'secondary'

const dots: Record<PillTone, string> = { danger: 'bg-danger', needsYou: 'bg-needs-you-ink', online: 'bg-online', secondary: 'bg-secondary-ink' }

export function StatusPill({ text, tone }: { text: string; tone: PillTone }) {
  return (
    <span className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full bg-selection px-2.5 text-[13px] font-medium text-ink" role="status">
      <span className={cn('size-2 rounded-full', dots[tone])} aria-hidden="true" />
      {text}
    </span>
  )
}

/** The bar along the top: close, or the title in a window of its own; the pill and what follows it; and the lines worth knowing under it. */
export function ScreenBar({ title, onClose, closeLabel, children, lines, problem }: { title: string; onClose?: () => void; closeLabel: string; children: ReactNode; lines: string[]; problem?: string | null }) {
  return (
    // Along the window's top: right of Usual Bot Desktop's traffic lights, and it moves the window.
    <div className="desktop-lights-row desktop-drag flex flex-col gap-1.5 border-b border-border px-3.5 py-2.5">
      <div className="flex min-h-8 items-center gap-2.5">
        {/* 44 px on the phone layout (narrower than 700 px), as every tap target there. */}
        {onClose ? (
          <Button type="button" variant="ghost" size="icon-sm" className="phone:size-11" aria-label={closeLabel} title={closeLabel} onClick={onClose}>
            <X aria-hidden="true" />
          </Button>
        ) : (
          <h1 className="m-0 min-w-0 truncate text-[13px] font-semibold text-ink">{title}</h1>
        )}
        {children}
      </div>
      {lines.map((line) => (
        <p key={line} className="text-[12px] leading-snug text-secondary-ink">
          {line}
        </p>
      ))}
      {problem && (
        <p className="text-[12px] text-danger" role="alert">
          {problem}
        </p>
      )}
    </div>
  )
}

/** A dark label over the picture, as the Mac's tinted glass. The picture is always on black, in light mode too. */
export function Overlay({ children, round = false }: { children: ReactNode; round?: boolean }) {
  return (
    <div
      className={cn(
        'flex items-center gap-2 border border-terminal-divider bg-terminal-background/80 text-[13px] text-terminal-ink shadow-float backdrop-blur-md',
        round ? 'rounded-full px-3.5 py-2' : 'max-w-sm flex-col rounded-[14px] p-5 text-center'
      )}
    >
      {children}
    </div>
  )
}

export function Working({ text }: { text: string }) {
  return (
    <Overlay round>
      <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
      <span role="status">{text}</span>
    </Overlay>
  )
}

export function Failed({ message, onRetry, disabled }: { message: string; onRetry: () => void; disabled: boolean }) {
  return (
    <Overlay>
      <p role="alert">{message}</p>
      <OverlayButton onClick={onRetry} disabled={disabled}>
        Try Again
      </OverlayButton>
    </Overlay>
  )
}

export function OverlayButton({ onClick, disabled, children }: { onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="cursor-pointer rounded-full bg-terminal-ink px-4 py-1.5 text-[13px] font-medium text-terminal-background outline-none hover:opacity-90 focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-default disabled:opacity-50"
    >
      {children}
    </button>
  )
}

/** Where the picture goes: black, the picture centred in it, the overlays over both. */
export function Stage({ children, overlay }: { children?: ReactNode; overlay?: ReactNode }) {
  return (
    <div className="relative min-h-0 flex-1 overflow-hidden bg-terminal-background">
      {children}
      {overlay && <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-4 [&>*]:pointer-events-auto">{overlay}</div>}
    </div>
  )
}
