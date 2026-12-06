/**
 * Port of UsualUI/SidePanel.swift: a panel at the chat's trailing edge, such as a Bot's profile or
 * a room's details. It slides in from the window's edge, has its own close button, and you drag its
 * leading edge to resize it. Its width is this browser's own, under `spec.key`.
 *
 * On a phone it's a page of its own over the chat, with Back, as iPhone pushes the profile.
 */
import { ChevronLeft, X } from 'lucide-react'
import { type ReactNode, useCallback, useRef, useState } from 'react'
import { IconButton } from '@/components/IconButton'
import { local } from '@/lib/storage'

export interface PanelSpec {
  /** Where this browser keeps its width. */
  key: string
  ideal: number
  min: number
  max: number
  closeTitle: string
}

export const profilePanel: PanelSpec = { key: 'profileWidth', ideal: 390, min: 390, max: 480, closeTitle: 'Close Profile' }
export const roomPanel: PanelSpec = { key: 'roomDetailsWidth', ideal: 300, min: 260, max: 400, closeTitle: 'Close Room Details' }

/** A width kept between the panel's least and most. */
export function clampedWidth(spec: PanelSpec, width: number): number {
  return Math.min(Math.max(width, spec.min), spec.max)
}

export function storedPanelWidth(spec: PanelSpec): number {
  const value = Number(local.get(spec.key))
  return clampedWidth(spec, Number.isFinite(value) && value > 0 ? value : spec.ideal)
}

/** Each panel's width, as you left it; setting one keeps it. */
export function usePanelWidths(): { widthOf(spec: PanelSpec): number; setWidth(spec: PanelSpec, width: number): void } {
  const [widths, setWidths] = useState<Record<string, number>>({})
  const widthOf = useCallback((spec: PanelSpec) => widths[spec.key] ?? storedPanelWidth(spec), [widths])
  const setWidth = useCallback((spec: PanelSpec, width: number) => {
    const kept = clampedWidth(spec, width)
    local.set(spec.key, String(Math.round(kept)))
    setWidths((current) => ({ ...current, [spec.key]: kept }))
  }, [])
  return { widthOf, setWidth }
}

/** A wide page's panel beside the chat. Leave 8 + 36 + 8 px at its top right for the close button. */
export function SidePanel({ spec, width, setWidth, label, onClose, children }: { spec: PanelSpec; width: number; setWidth: (width: number) => void; label: string; onClose: () => void; children: ReactNode }) {
  const start = useRef<{ x: number; width: number } | null>(null)
  return (
    <aside aria-label={label} className="panel-slide-in relative flex h-full shrink-0 flex-col overflow-hidden border-l border-border bg-window" style={{ width }}>
      <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto thin-scroll">{children}</div>
      <div className="absolute top-[9px] right-2 z-10">
        <IconButton label={spec.closeTitle} icon={X} onClick={onClose} />
      </div>
      {/* The line between the chat and the panel, and a strip over it to drag. */}
      <div
        aria-hidden="true"
        className="absolute top-0 bottom-0 -left-1 z-10 w-2 cursor-col-resize touch-none"
        onPointerDown={(event) => {
          if (event.button !== 0) return
          event.currentTarget.setPointerCapture(event.pointerId)
          start.current = { x: event.clientX, width }
        }}
        onPointerMove={(event) => {
          if (start.current) setWidth(start.current.width - (event.clientX - start.current.x))
        }}
        onPointerUp={() => (start.current = null)}
        onPointerCancel={() => (start.current = null)}
      />
    </aside>
  )
}

/**
 * A phone's pushed page: the panel's content under a bar with Back. `bare` leaves the bar to the
 * content, for one that has pages of its own (a Bot's profile), so the page shows one Back, not two.
 */
export function PhonePage({ label, backLabel, onBack, bare = false, children }: { label: string; backLabel: string; onBack: () => void; bare?: boolean; children: ReactNode }) {
  return (
    <section aria-label={label} className="push-in absolute inset-0 z-20 flex flex-col bg-window">
      {!bare && (
        <header className="flex h-[60px] shrink-0 items-center px-3">
          <IconButton label={backLabel} icon={ChevronLeft} size={44} onClick={onBack} />
        </header>
      )}
      <div className={bare ? 'flex min-h-0 flex-1 flex-col' : 'min-h-0 flex-1 overflow-y-auto thin-scroll'}>{children}</div>
    </section>
  )
}
