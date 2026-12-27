/**
 * Port of UsualUI/Pictures/PictureViewer.swift, PictureViewerPresenting.swift and
 * PictureActions.swift: one picture full size over the page, with next and previous through its
 * chat's others (`picturesIn`). ← and →, Esc, + and − and 0, a double click, a pinch or ⌘-scroll
 * to zoom, and a drag to move round a zoomed one; on a phone, swipe across to move and down to
 * close. Only the picture shown is fetched.
 */
import { ChevronLeft, ChevronRight, Copy, Download, LoaderCircle, MessageSquareText, X } from 'lucide-react'
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { announce } from '@/components/announce'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { useShellNavigation } from '@/features/shell/navigation'
import { fileName, MediaContext, useGatewayFile, useMediaSource } from '@/features/thread/mediaSource'
import { cn } from '@/lib/utils'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import {
  type ChatPicture,
  fullSize,
  isZoomed,
  type MemberOf,
  movedZoom,
  pictureCaption,
  pictureIndex,
  picturesIn,
  type PictureZoom,
  spokenPicture,
  toggledZoom,
  zoomedTo,
  zoomStep
} from '@/features/pictures/chatPictures'

interface PictureShowing {
  /** Oldest first. */
  pictures: ChatPicture[]
  start: number
  chatName: string
  contactId: string
}

/**
 * A chat's or room's picture viewer: `open` shows a picture among the chat's others, or alone when
 * it isn't one of them; `viewer` goes inside the conversation's `MediaContext`.
 */
export function usePictureViewer(items: readonly TranscriptItem[], chatName: string, contactId: string, memberOf?: MemberOf): { open: (path: string, profile: string | null) => void; viewer: ReactNode } {
  const [showing, setShowing] = useState<PictureShowing | null>(null)
  const latest = useRef({ items, chatName, contactId, memberOf })
  useEffect(() => {
    latest.current = { items, chatName, contactId, memberOf }
  })
  const open = useCallback((path: string, profile: string | null) => {
    const { items, chatName, contactId, memberOf } = latest.current
    const pictures = picturesIn(items, memberOf)
    const start = pictureIndex(pictures, path, profile)
    const alone: ChatPicture = { id: 'opened', path, name: fileName(path), profile, author: null, date: null, itemId: null }
    setShowing(start === null ? { pictures: [alone], start: 0, chatName, contactId } : { pictures, start, chatName, contactId })
  }, [])
  const viewer = showing && <PictureViewer showing={showing} close={() => setShowing(null)} />
  return { open, viewer }
}

// The Mac's are Liquid Glass. Dark here, so the white icon reads over a light picture too.
const glass = 'flex size-[38px] shrink-0 cursor-pointer items-center justify-center rounded-full bg-black/45 text-white ring-1 ring-white/20 backdrop-blur-md outline-none hover:bg-black/60 focus-visible:ring-[3px] focus-visible:ring-white/70 disabled:cursor-default disabled:opacity-50'

function PictureViewer({ showing, close }: { showing: PictureShowing; close: () => void }) {
  const source = useMediaSource()
  const navigation = useShellNavigation()
  const [index, setIndex] = useState(showing.start)
  const [zoom, setZoom] = useState<PictureZoom>(fullSize)
  const [blob, setBlob] = useState<Blob | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const { pictures, chatName } = showing
  const picture = pictures[Math.min(index, pictures.length - 1)]
  // A member's picture is read from its own profile.
  const pictureSource = useMemo(() => (source ? { ...source, profile: picture.profile ?? source.profile } : null), [source, picture.profile])

  const step = (by: number) => {
    const next = index + by
    if (next < 0 || next >= pictures.length) return
    setIndex(next)
    setZoom(fullSize)
    setBlob(null)
    announce(spokenPicture(pictures[next], next, pictures.length, chatName))
  }

  const tell = (text: string) => {
    setNote(text)
    announce(text)
    setTimeout(() => setNote((current) => (current === text ? null : current)), 1600)
  }

  const copy = () => {
    if (!blob) return
    void copyPicture(blob).then((copied) => tell(copied ? 'Copied' : 'Couldn’t copy the picture. Your browser didn’t allow it.'))
  }

  const download = () => {
    if (!blob) return
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = picture.name
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }

  const showInChat = picture.itemId === null ? null : () => {
    close()
    navigation.openContact(showing.contactId, { messageId: picture.itemId ?? undefined, replace: true })
  }

  const onKeyDown = (event: React.KeyboardEvent) => {
    const command = event.metaKey || event.ctrlKey
    if (!command && !event.altKey && !event.shiftKey && event.key === 'ArrowLeft') step(-1)
    else if (!command && !event.altKey && !event.shiftKey && event.key === 'ArrowRight') step(1)
    else if (event.key === '+' || event.key === '=') setZoom((current) => zoomedTo(current, current.scale * zoomStep))
    else if (event.key === '-') setZoom((current) => zoomedTo(current, current.scale / zoomStep))
    else if (event.key === '0') setZoom(fullSize)
    else if (command && event.key.toLowerCase() === 'c' && !window.getSelection()?.toString()) copy()
    else return
    event.preventDefault()
  }

  const actions = (
    <>
      {showInChat && (
        <button type="button" aria-label="Show in Chat" title="Show in Chat" onClick={showInChat} className={glass}>
          <MessageSquareText className="size-4" aria-hidden="true" />
        </button>
      )}
      <button type="button" aria-label="Copy" title="Copy" onClick={copy} disabled={!blob} className={glass}>
        <Copy className="size-4" aria-hidden="true" />
      </button>
      <button type="button" aria-label="Download" title="Download" onClick={download} disabled={!blob} className={glass}>
        <Download className="size-4" aria-hidden="true" />
      </button>
    </>
  )

  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent
        showCloseButton={false}
        onKeyDown={onKeyDown}
        // The same dark room in light and dark, as Photos shows pictures.
        className="top-0 left-0 flex h-dvh w-full max-w-none translate-x-0 translate-y-0 flex-col gap-0 rounded-none border-0 bg-black/90 p-0 text-white shadow-none sm:max-w-none"
      >
        <MediaContext.Provider value={pictureSource}>
          <PictureStage key={picture.id} picture={picture} zoom={zoom} setZoom={setZoom} onBlob={setBlob} step={step} close={close} label={spokenPicture(picture, index, pictures.length, chatName)} />
        </MediaContext.Provider>
        {/* Clear of Usual Bot Desktop's traffic lights: beside them, or below them on the phone's layout. */}
        <div className="desktop-lights-row desktop-lights-below desktop-drag pointer-events-none absolute inset-x-0 top-0 flex items-center gap-3 bg-gradient-to-b from-black/55 to-transparent px-4 pt-3 pb-5">
          <DialogClose aria-label="Close" title="Close" className={cn(glass, 'pointer-events-auto')}>
            <X className="size-4" aria-hidden="true" />
          </DialogClose>
          <div className="flex min-w-0 flex-1 flex-col">
            <DialogTitle className="truncate text-[14px] font-semibold text-white">{picture.name}</DialogTitle>
            <DialogDescription className="truncate text-[12px] text-white/70">{pictureCaption(picture, index, pictures.length, chatName)}</DialogDescription>
          </div>
          <div className="pointer-events-auto flex items-center gap-2 max-[699.98px]:hidden">{actions}</div>
        </div>
        {/* On a phone you swipe; elsewhere the arrows are beside the picture. */}
        <div className="pointer-events-none absolute inset-y-0 left-4 flex items-center max-[699.98px]:hidden">
          {index > 0 && (
            <button type="button" aria-label="Previous Picture" title="Previous Picture" onClick={() => step(-1)} className={cn(glass, 'pointer-events-auto')}>
              <ChevronLeft className="size-5" aria-hidden="true" />
            </button>
          )}
        </div>
        <div className="pointer-events-none absolute inset-y-0 right-4 flex items-center max-[699.98px]:hidden">
          {index < pictures.length - 1 && (
            <button type="button" aria-label="Next Picture" title="Next Picture" onClick={() => step(1)} className={cn(glass, 'pointer-events-auto')}>
              <ChevronRight className="size-5" aria-hidden="true" />
            </button>
          )}
        </div>
        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col items-center gap-3 pt-5 pb-[max(12px,env(safe-area-inset-bottom))] max-[699.98px]:bg-gradient-to-t max-[699.98px]:from-black/55 max-[699.98px]:to-transparent">
          {note && <span className="rounded-full bg-black/60 px-3.5 py-2 text-[13px] font-medium text-white ring-1 ring-white/20 backdrop-blur-md">{note}</span>}
          <div className="pointer-events-auto flex items-center gap-5 min-[700px]:hidden">{actions}</div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

interface StageProps {
  picture: ChatPicture
  zoom: PictureZoom
  setZoom: (zoom: PictureZoom | ((current: PictureZoom) => PictureZoom)) => void
  onBlob: (blob: Blob | null) => void
  step: (by: number) => void
  close: () => void
  label: string
}

/** The picture itself, and what a pointer, a finger or a wheel does to it. */
function PictureStage({ picture, zoom, setZoom, onBlob, step, close, label }: StageProps) {
  const { phase, retry } = useGatewayFile(picture.path)
  const stage = useRef<HTMLDivElement>(null)
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  // A pinch holds the gesture until every finger is up, so the one lifted last doesn't drag.
  const gesture = useRef({ startX: 0, startY: 0, distance: null as number | null, pinch: 1, pinching: false, lastTap: 0, type: 'mouse' })
  const [drag, setDrag] = useState({ x: 0, y: 0 })
  const [pinch, setPinch] = useState(1)
  const moving = drag.x !== 0 || drag.y !== 0 || pinch !== 1

  useEffect(() => {
    onBlob(phase.kind === 'ready' ? phase.blob : null)
  }, [phase, onBlob])

  // ⌘-scroll or a trackpad pinch zooms; a zoomed picture scrolls round. Not passive, to keep the page still.
  useEffect(() => {
    const element = stage.current
    if (!element) return
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      if (event.ctrlKey || event.metaKey) setZoom((current) => zoomedTo(current, current.scale * Math.exp(-event.deltaY * 0.01)))
      else setZoom((current) => movedZoom(current, -event.deltaX, -event.deltaY, element.clientWidth, element.clientHeight))
    }
    element.addEventListener('wheel', onWheel, { passive: false })
    return () => element.removeEventListener('wheel', onWheel)
  }, [setZoom])

  const distance = () => {
    const [a, b] = [...pointers.current.values()]
    return Math.hypot(a.x - b.x, a.y - b.y)
  }

  const onPointerDown = (event: React.PointerEvent) => {
    event.currentTarget.setPointerCapture(event.pointerId)
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    gesture.current.type = event.pointerType
    if (pointers.current.size === 2) {
      gesture.current.distance = distance()
      gesture.current.pinching = true
      setDrag({ x: 0, y: 0 })
    } else if (pointers.current.size === 1) {
      gesture.current.startX = event.clientX
      gesture.current.startY = event.clientY
    }
  }

  const onPointerMove = (event: React.PointerEvent) => {
    if (!pointers.current.has(event.pointerId)) return
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    if (pointers.current.size === 2 && gesture.current.distance) {
      gesture.current.pinch = distance() / gesture.current.distance
      setPinch(gesture.current.pinch)
    } else if (pointers.current.size === 1 && !gesture.current.pinching) setDrag({ x: event.clientX - gesture.current.startX, y: event.clientY - gesture.current.startY })
  }

  const onPointerUp = (event: React.PointerEvent) => {
    if (!pointers.current.has(event.pointerId)) return
    pointers.current.delete(event.pointerId)
    const element = stage.current
    if (gesture.current.pinching) {
      const pinched = gesture.current.pinch
      if (pinched !== 1) setZoom((current) => zoomedTo(current, current.scale * pinched))
      gesture.current.pinch = 1
      gesture.current.distance = null
      setPinch(1)
      if (pointers.current.size === 0) gesture.current.pinching = false
      return
    }
    if (pointers.current.size > 0) return
    const moved = { x: event.clientX - gesture.current.startX, y: event.clientY - gesture.current.startY }
    setDrag({ x: 0, y: 0 })
    if (isZoomed(zoom)) {
      if (element) setZoom((current) => movedZoom(current, moved.x, moved.y, element.clientWidth, element.clientHeight))
    } else if (event.pointerType !== 'mouse') {
      if (Math.abs(moved.x) > Math.abs(moved.y) && Math.abs(moved.x) > 60) step(moved.x < 0 ? 1 : -1)
      else if (moved.y > 120) close()
    }
    // A finger's double tap; a mouse's double click is `onDoubleClick`.
    if (event.pointerType !== 'mouse' && Math.hypot(moved.x, moved.y) < 10) {
      const now = event.timeStamp
      if (now - gesture.current.lastTap < 300) {
        setZoom(toggledZoom)
        gesture.current.lastTap = 0
      } else gesture.current.lastTap = now
    }
  }

  // Zoomed, a drag moves the picture; at full size a finger's drag follows across, or down to close.
  const offset = isZoomed(zoom) ? { x: zoom.x + drag.x, y: zoom.y + drag.y } : Math.abs(drag.x) > Math.abs(drag.y) ? { x: drag.x, y: 0 } : { x: 0, y: Math.max(0, drag.y) }
  const scale = zoom.scale * pinch

  return (
    <div
      ref={stage}
      className="relative flex min-h-0 flex-1 touch-none items-center justify-center overflow-hidden px-[72px] pt-16 pb-8 select-none max-[699.98px]:p-0"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      // Some browsers make a double tap a double click too, which would zoom back out.
      onDoubleClick={() => gesture.current.type === 'mouse' && setZoom(toggledZoom)}
    >
      {phase.kind === 'ready' ? (
        <img
          src={phase.url}
          alt={label}
          draggable={false}
          className={cn('max-h-full max-w-full object-contain', !moving && 'transition-transform duration-200 ease-out', isZoomed(zoom) ? 'cursor-grab' : 'cursor-zoom-in')}
          style={{ transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})` }}
        />
      ) : phase.kind === 'failed' ? (
        <div className="flex max-w-80 flex-col items-center gap-2.5 px-8 text-center text-[13px] text-white/80">
          <span>{phase.message}</span>
          <button type="button" onClick={retry} className="cursor-pointer rounded-full border border-white/30 px-3 py-1 text-[13px] text-white outline-none hover:bg-white/10 focus-visible:ring-[3px] focus-visible:ring-white/60">
            Try Again
          </button>
        </div>
      ) : (
        <LoaderCircle className="size-5 animate-spin text-white/70" role="status" aria-label={`Getting ${picture.name}`} />
      )}
    </div>
  )
}

/**
 * Puts the picture on the clipboard as itself, so it pastes as a picture. Browsers take PNG, so
 * another kind is drawn into one first; handed over as a promise, which Safari needs to keep the click.
 */
async function copyPicture(blob: Blob): Promise<boolean> {
  if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') return false
  const png = blob.type === 'image/png' ? Promise.resolve(blob) : asPNG(blob)
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })])
    return true
  } catch {
    return false
  }
}

async function asPNG(blob: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(blob)
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0)
  return new Promise((resolve, reject) => canvas.toBlob((png) => (png ? resolve(png) : reject(new Error('No PNG'))), 'image/png'))
}
