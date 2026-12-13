/**
 * Port of UsualUI/Thread/DetectedTextActions.swift and DetectedCalendar.swift: a date, a street
 * address, a phone number or a file path in a message, underlined quietly in the text's own colour
 * so a reply full of dates doesn't read as a page of links. A click or tap shows what it can do,
 * as the Mac's menu and the iPhone's sheet do.
 */
import { CalendarPlus, Copy, FileText, MapPin, Phone } from 'lucide-react'
import { type ComponentProps, type ReactNode, useContext, useRef, useState } from 'react'
import { announce } from '@/components/announce'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { DetectedItemsContext } from '@/features/thread/detectedMarks'
import { fileName, openMedia, useMediaSource } from '@/features/thread/mediaSource'
import { calendarFile, copiedPath, type DetectedItem, detectedEvent, dialled, mapsURL } from '@/model/chat/detectedText'

/** The `<data>` a reply's Markdown marks its items with (`rehypeDetected`). */
export function DetectedData({ value, children }: ComponentProps<'data'> & { node?: unknown }) {
  const items = useContext(DetectedItemsContext)
  const item = items[Number(value)]
  return item ? <DetectedWords item={item}>{children}</DetectedWords> : <>{children}</>
}

const underline = { textDecorationColor: 'color-mix(in srgb, currentColor 45%, transparent)' }

export function DetectedWords({ item, children }: { item: DetectedItem; children: ReactNode }) {
  const source = useMediaSource()
  const copy = (words: string) => void navigator.clipboard?.writeText(words).then(() => announce('Copied'))
  const kind = item.kind
  const [open, setOpen] = useState(false)
  const touched = useRef(false)
  return (
    <DropdownMenu open={open} onOpenChange={setOpen} modal={false}>
      <DropdownMenuTrigger asChild>
        {/* A span, not a button, so the words still select with the rest of the message. A
            finger opens it on a tap, not as it lands: it may be starting to scroll. Nor does
            holding it open the message's own menu. */}
        <span
          role="button"
          tabIndex={0}
          onPointerDown={(event) => {
            touched.current = event.pointerType !== 'mouse'
            if (touched.current) {
              event.preventDefault()
              event.stopPropagation()
            }
          }}
          onClick={() => {
            if (touched.current) setOpen(true)
          }}
          className="cursor-pointer rounded-[3px] underline underline-offset-[3px] outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50" style={underline}>
          {children}
        </span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-w-80 bg-floating shadow-float">
        <DropdownMenuLabel className="truncate text-[12px] font-normal text-secondary-ink">{item.text}</DropdownMenuLabel>
        {kind.type === 'date' && (
          <>
            <DropdownMenuItem onSelect={() => addToCalendar(item)}>
              <CalendarPlus aria-hidden="true" /> Add to Calendar
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => copy(item.text)}>
              <Copy aria-hidden="true" /> Copy
            </DropdownMenuItem>
          </>
        )}
        {kind.type === 'address' && (
          <>
            <DropdownMenuItem asChild>
              <a href={mapsURL(item.text)} target="_blank" rel="noopener noreferrer">
                <MapPin aria-hidden="true" /> Open in Maps
              </a>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => copy(item.text)}>
              <Copy aria-hidden="true" /> Copy Address
            </DropdownMenuItem>
          </>
        )}
        {kind.type === 'phone' && (
          <>
            <DropdownMenuItem asChild>
              <a href={`tel:${dialled(kind.number)}`}>
                <Phone aria-hidden="true" /> Call
              </a>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => copy(item.text)}>
              <Copy aria-hidden="true" /> Copy Phone Number
            </DropdownMenuItem>
          </>
        )}
        {kind.type === 'path' && (
          <>
            {/* The Mac shows a path in Finder when it's on that Mac. A browser has no Finder, and
                the path is on the gateway's machine, so a file opens in the viewer beside the
                chat; a folder has nothing to show there. */}
            {source && isFile(kind.path) && (
              <DropdownMenuItem onSelect={() => openMedia(source, { name: fileName(copiedPath(kind.path)), path: copiedPath(kind.path) })}>
                <FileText aria-hidden="true" /> Open
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onSelect={() => copy(copiedPath(kind.path))}>
              <Copy aria-hidden="true" /> Copy Path
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** A file's name has an extension; a folder's path usually doesn't, or ends in a slash. */
function isFile(path: string): boolean {
  return !path.endsWith('/') && /\.[A-Za-z0-9]{1,8}$/.test(fileName(path))
}

/**
 * Add to Calendar: an iCalendar file, which the browser hands to the calendar app (on iPhone and
 * Mac, Calendar asks which calendar it goes in). Nothing is added without you.
 */
function addToCalendar(item: DetectedItem) {
  const event = detectedEvent(item)
  if (!event) return
  const file = new Blob([calendarFile(event, new Date())], { type: 'text/calendar' })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(file)
  link.download = 'Event.ics'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}
