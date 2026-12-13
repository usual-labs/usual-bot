/**
 * Port of UsualUI/Pictures/MarkupSheet.swift.
 *
 * Mark up a picture waiting in the message box before it goes: draw on it, and drop numbered pins
 * with a short note each. Done puts the marked-up copy in its place, with the notes to send as
 * text; Cancel leaves the picture as it was.
 */
import { MapPin, PenLine, Trash2, Undo2 } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { decodePicture, drawMarkup, markupInk, renderMarkup } from '@/features/composer/markupDrawing'
import { isAppleKeyboard } from '@/features/shell/keyboard'
import type { Attachment } from '@/model/chat/attachment'
import { Markup, type MarkPoint } from '@/model/chat/markup'

type Tool = 'draw' | 'pin'

/** `pixels`' shape, as big as fits in `space`. */
function fitted(pixels: { width: number; height: number }, space: { width: number; height: number }) {
  if (pixels.width <= 0 || pixels.height <= 0) return space
  const scale = Math.min(space.width / pixels.width, space.height / pixels.height)
  return { width: Math.floor(pixels.width * scale), height: Math.floor(pixels.height * scale) }
}

/** "Picture with 2 pins: 1, the button is cut off. 2, no note yet." */
function spokenPicture(markup: Markup): string {
  if (markup.pins.length === 0) return markup.strokes.length === 0 ? 'Picture, not marked yet' : 'Picture with drawing'
  const pins = markup.pins.map((pin, index) => `${index + 1}, ${pin.note === '' ? 'no note yet' : pin.note}`)
  return `Picture with ${markup.pins.length === 1 ? '1 pin' : `${markup.pins.length} pins`}: ${pins.join('. ')}`
}

export function MarkupDialog({
  original,
  markup: before,
  onClose,
  done
}: {
  /** The picture as you attached it: marks always start from it, so marking up again doesn't draw over the last marks. */
  original: Attachment
  /** Marks made on it before, to carry on with. */
  markup: Markup
  onClose: () => void
  done: (marked: Attachment | null, markup: Markup) => void
}) {
  const [markup, setMarkup] = useState(before)
  const [picture, setPicture] = useState<ImageBitmap | null>(null)
  const [failed, setFailed] = useState(false)
  /** The marks couldn't be drawn into the picture. */
  const [renderFailed, setRenderFailed] = useState(false)
  const [tool, setTool] = useState<Tool>('draw')
  const [drawing, setDrawing] = useState<MarkPoint[]>([])
  const [focusedPin, setFocusedPin] = useState<string | null>(null)
  const [space, setSpace] = useState({ width: 0, height: 0 })
  const area = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const notes = useRef(new Map<string, HTMLInputElement>())
  const pointer = useRef<number | null>(null)

  useEffect(() => {
    let current = true
    void decodePicture(original.data).then((decoded) => {
      if (!current) return decoded?.close()
      setPicture(decoded)
      setFailed(decoded === null)
    })
    return () => {
      current = false
    }
  }, [original.data])
  useEffect(() => () => picture?.close(), [picture])

  // The picture as big as fits, however the dialog is sized.
  useLayoutEffect(() => {
    const element = area.current
    if (!element) return
    const observer = new ResizeObserver(() => setSpace({ width: element.clientWidth, height: element.clientHeight }))
    observer.observe(element)
    return () => observer.disconnect()
  }, [picture])

  const size = picture ? fitted(picture, space) : null
  useLayoutEffect(() => {
    const element = canvas.current
    const context = element?.getContext('2d')
    if (!element || !context || !picture || !size) return
    const scale = window.devicePixelRatio || 1
    element.width = Math.max(1, Math.round(size.width * scale))
    element.height = Math.max(1, Math.round(size.height * scale))
    context.drawImage(picture, 0, 0, element.width, element.height)
    drawMarkup(context, element.width, element.height, markup, drawing)
  })

  useEffect(() => {
    if (focusedPin) notes.current.get(focusedPin)?.focus()
  }, [focusedPin])

  const unit = (event: React.PointerEvent<HTMLCanvasElement>): MarkPoint => {
    const rect = event.currentTarget.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) return { x: 0, y: 0 }
    return { x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height }
  }

  const dropPin = (point: MarkPoint) => {
    const dropped = markup.pin(point)
    setMarkup(dropped.markup)
    setFocusedPin(dropped.id)
  }

  const finish = async () => {
    if (!picture) return
    // Nothing marked: the picture as it was, and no notes.
    if (markup.isEmpty) {
      done(null, markup)
      return onClose()
    }
    const rendered = await renderMarkup(picture, markup, original.name)
    if (!rendered) return setRenderFailed(true)
    done({ id: original.id, name: rendered.name, data: rendered.data, notes: markup.notes }, markup)
    onClose()
  }

  const onKeyDown = (event: React.KeyboardEvent) => {
    // Not while a note is being typed: ⌘Z there undoes the typing, not the last pin.
    const command = isAppleKeyboard() ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey
    if (!command || event.shiftKey || event.altKey || event.key.toLowerCase() !== 'z' || event.target instanceof HTMLInputElement) return
    event.preventDefault()
    setMarkup((now) => now.undo())
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent onKeyDown={onKeyDown} className="flex h-[min(760px,calc(100%-32px))] flex-col gap-3 bg-floating shadow-float sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Mark Up</DialogTitle>
          <DialogDescription>
            {tool === 'pin' ? 'Tap the picture to drop a numbered pin, then write what it’s about.' : 'Draw on the picture, or pick Pin to drop numbered notes. The notes go with the picture as text.'}
          </DialogDescription>
        </DialogHeader>
        <div ref={area} className="relative flex min-h-0 flex-1 items-center justify-center">
          {picture && size ? (
            <canvas
              ref={canvas}
              role="img"
              aria-label={spokenPicture(markup)}
              className="touch-none rounded-md"
              style={{ width: size.width, height: size.height, cursor: tool === 'pin' ? 'copy' : 'crosshair' }}
              onPointerDown={(event) => {
                if (pointer.current !== null) return
                pointer.current = event.pointerId
                event.currentTarget.setPointerCapture(event.pointerId)
                if (tool === 'draw') setDrawing([unit(event)])
              }}
              onPointerMove={(event) => {
                if (pointer.current !== event.pointerId || tool !== 'draw') return
                const point = unit(event)
                setDrawing((line) => [...line, point])
              }}
              onPointerUp={(event) => {
                if (pointer.current !== event.pointerId) return
                pointer.current = null
                if (tool === 'pin') return dropPin(unit(event))
                setMarkup((now) => now.draw(drawing))
                setDrawing([])
              }}
              onPointerCancel={() => {
                pointer.current = null
                setDrawing([])
              }}
            />
          ) : failed ? (
            <p className="px-8 text-center text-[13px] text-secondary-ink">This picture can’t be marked up. You can still send it as it is.</p>
          ) : (
            <span className="text-[13px] text-secondary-ink" role="status">
              Opening the picture…
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <ToggleGroup type="single" variant="outline" size="sm" aria-label="Tool" value={tool} onValueChange={(value) => value && setTool(value as Tool)}>
            <ToggleGroupItem value="draw" className="px-3">
              <PenLine aria-hidden="true" />
              Draw
            </ToggleGroupItem>
            <ToggleGroupItem value="pin" className="px-3">
              <MapPin aria-hidden="true" />
              Pin
            </ToggleGroupItem>
          </ToggleGroup>
          {/* What the Mac offers VoiceOver on the picture itself. */}
          <button type="button" className="sr-only" disabled={!picture} onClick={() => dropPin({ x: 0.5, y: 0.5 })}>
            Add Pin in the Middle
          </button>
          <span className="flex-1" />
          <Button variant="outline" size="sm" disabled={!markup.canUndo} onClick={() => setMarkup(markup.undo())}>
            <Undo2 aria-hidden="true" />
            Undo
          </Button>
          <Button variant="outline" size="sm" disabled={markup.isEmpty} onClick={() => setMarkup(new Markup())}>
            <Trash2 aria-hidden="true" />
            Clear
          </Button>
        </div>
        {renderFailed && <p className="text-[12.5px] text-secondary-ink">The marks couldn’t be drawn into the picture. Try Done again, or Cancel to send it as it is.</p>}
        {markup.pins.length > 0 && (
          <ol className="thin-scroll flex max-h-[180px] flex-col gap-2 overflow-y-auto border-t border-border pt-3">
            {markup.pins.map((pin, index) => (
              <li key={pin.id} className="flex items-center gap-2.5">
                <span className="grid size-[22px] shrink-0 place-items-center rounded-full text-[12px] font-bold text-white" style={{ background: markupInk }} aria-hidden="true">
                  {index + 1}
                </span>
                <input
                  ref={(element) => {
                    if (element) notes.current.set(pin.id, element)
                    else notes.current.delete(pin.id)
                  }}
                  value={pin.note}
                  placeholder={`Note for pin ${index + 1}`}
                  aria-label={`Pin ${index + 1}`}
                  onChange={(event) => setMarkup(markup.setNote(pin.id, event.target.value))}
                  onFocus={() => setFocusedPin(pin.id)}
                  onBlur={() => setFocusedPin(null)}
                  className="h-8 min-w-0 flex-1 rounded-md border border-border bg-pane px-2.5 text-[13px] text-ink outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                />
              </li>
            ))}
          </ol>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!picture} onClick={() => void finish()}>
            Done
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
