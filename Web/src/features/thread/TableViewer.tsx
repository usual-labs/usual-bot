/**
 * A reply's table opened to read, over the page: a sheet as large as the table, up to the window. Close is at
 * the window's top right and Zoom Out, Zoom In and Copy at its bottom, not on the sheet: they stay under the
 * pointer as a zoom changes its size, and cover no row. Its column names stay put while the rows scroll. The keys
 * scroll it, as they do any focused page.
 */
import { Check, Copy, X, ZoomIn, ZoomOut } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useDismissal } from '@/components/dismissal'
import { ContextMenuEntries, separator } from '@/components/menu'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu'
import { Dialog, DialogClose, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { clickCloses } from '@/features/pictures/chatPictures'
import { usePageZoom } from '@/features/shell/menuBar'
import type { ShownTable } from '@/features/thread/ReplyTable'
import { tableZoomHome, tableZooms } from '@/features/thread/tableTools'

export function TableViewer({ table, close }: { table: ShownTable; close: () => void }) {
  const { dismiss, dialog, content } = useDismissal(close)
  const [level, setLevel] = useState<number>(tableZoomHome)
  const press = useRef({ at: 0, x: 0, y: 0, beside: false })
  const quietSince = useRef(performance.now())
  const rows = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const took = () => (quietSince.current = performance.now())
    window.addEventListener('focus', took)
    return () => window.removeEventListener('focus', took)
  }, [])
  const zoomIn = () => setLevel((current) => Math.min(current + 1, tableZooms.length - 1))
  const zoomOut = () => setLevel((current) => Math.max(current - 1, 0))
  usePageZoom({ in: zoomIn, out: zoomOut, reset: () => setLevel(tableZoomHome) })

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (!event.metaKey && !event.ctrlKey) return
    if (event.key === '+' || event.key === '=') zoomIn()
    else if (event.key === '-') zoomOut()
    else if (event.key === '0') setLevel(tableZoomHome)
    else if (event.key.toLowerCase() === 'c' && !window.getSelection()?.toString()) table.copy()
    else return
    event.preventDefault()
  }

  return (
    <Dialog {...dialog}>
      <DialogContent
        {...content}
        fillsWindow
        showCloseButton={false}
        onKeyDown={onKeyDown}
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          rows.current?.focus()
        }}
        onPointerDown={(event) => (press.current = { at: performance.now(), x: event.clientX, y: event.clientY, beside: event.target === event.currentTarget })}
        onPointerUp={(event) => {
          const { at, x, y, beside } = press.current
          if (clickCloses({ beside: beside && event.target === event.currentTarget, zoomed: false, moved: { x: event.clientX - x, y: event.clientY - y }, pressedAt: at, quietSince: quietSince.current })) dismiss()
        }}
        className="top-0 left-0 flex h-dvh w-full max-w-none translate-x-0 translate-y-0 flex-col gap-0 rounded-none border-0 bg-black/40 p-0 shadow-none sm:max-w-none phone:bg-bubble"
      >
        <DialogTitle className="sr-only">Table</DialogTitle>
        {/* A near miss on Close isn't the scrim. */}
        <div className="pointer-events-none flex h-14 shrink-0 items-center justify-end phone:px-4">
          <span className="pointer-events-auto p-2">
            <DialogClose aria-label="Close" title="Close" className="flex size-[38px] cursor-pointer items-center justify-center rounded-full bg-black/45 text-white ring-1 ring-white/20 backdrop-blur-md outline-none hover:bg-black/60 focus-visible:ring-[3px] focus-visible:ring-white/70">
              <X className="size-4" aria-hidden="true" />
            </DialogClose>
          </span>
        </div>
        <ContextMenu onOpenChange={(open) => !open && (quietSince.current = performance.now())}>
          {/* Beside the sheet is the scrim, which closes. */}
          <div className="pointer-events-none flex min-h-0 flex-1 items-center justify-center wide:px-[34px] phone:items-stretch">
            <ContextMenuTrigger asChild>
              <div className="pointer-events-auto flex max-h-full max-w-full min-w-[min(560px,100%)] flex-col overflow-hidden rounded-[18px] bg-bubble text-ink wide:pt-3 wide:shadow-float wide:ring-1 wide:ring-border phone:w-full phone:rounded-none">
                <div ref={rows} tabIndex={0} role="region" aria-label="Table" className="message-markdown message-text expanded-table thin-scroll min-h-0 flex-1 overflow-auto px-7 pb-3 outline-none phone:px-4">
                  <div style={{ fontSize: `${tableZooms[level]}em` }}>
                    <table>{table.rows}</table>
                  </div>
                </div>
              </div>
            </ContextMenuTrigger>
          </div>
          <ContextMenuContent className="min-w-52">
            <ContextMenuEntries
              entries={[
                ...table.copyEntries,
                separator,
                { kind: 'item', label: 'Zoom In', icon: ZoomIn, onSelect: zoomIn, disabled: level === tableZooms.length - 1 },
                { kind: 'item', label: 'Zoom Out', icon: ZoomOut, onSelect: zoomOut, disabled: level === 0 }
              ]}
            />
          </ContextMenuContent>
        </ContextMenu>
        <div className="pointer-events-none flex shrink-0 justify-center p-2">
          <div className="pointer-events-auto p-2">
            <div className="flex items-center gap-1 rounded-full bg-bubble p-1 text-ink shadow-float ring-1 ring-border">
              <PillButton label="Zoom Out" icon={ZoomOut} onClick={zoomOut} disabled={level === 0} />
              <PillButton label="Zoom In" icon={ZoomIn} onClick={zoomIn} disabled={level === tableZooms.length - 1} />
              <span aria-hidden="true" className="h-5 w-px bg-secondary-ink/35" />
              <PillButton label={table.copied ? 'Copied' : 'Copy Table'} icon={table.copied ? Check : Copy} onClick={table.copy} />
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

function PillButton({ label, icon: Icon, onClick, disabled }: { label: string; icon: typeof Copy; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} disabled={disabled} className="flex size-9 cursor-pointer items-center justify-center rounded-full outline-none hover:bg-selection focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-default disabled:opacity-40 phone:size-11">
      <Icon className="size-4" aria-hidden="true" />
    </button>
  )
}
