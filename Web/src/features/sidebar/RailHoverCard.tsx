/**
 * The narrow sidebar's chats are pictures alone, so resting the pointer on one shows its name and what the
 * wide sidebar's row would say under it. When and where is `railHover.ts`. A screen reader hears the same
 * from the row itself.
 */
import { type PointerEvent, type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ContactAvatar } from '@/components/avatar/AgentAvatar'
import { previewText } from '@/features/sidebar/speech'
import type { Contact } from '@/model/contact'
import { RailHover, railCard, railCardPlace, railHoverDelayMs } from '@/model/sidebar/railHover'
import { cn } from '@/lib/utils'

/** What goes on the rail's list, and the card while one shows. `enabled` only in the rail: the wide rows say it all. */
export function useRailHover(enabled: boolean, contactOf: (id: string) => Contact | undefined, membersOf: (contact: Contact) => Contact[]) {
  const hover = useMemo(() => new RailHover(), [])
  const [phase, setPhase] = useState(hover.phase)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const isActive = enabled && (phase.kind === 'waiting' || phase.kind === 'showing')

  const point = (id: string | null) => {
    if (hover.pointer(id, Date.now()) && id !== null) {
      if (timer.current !== null) clearTimeout(timer.current)
      timer.current = setTimeout(() => {
        hover.fire(id)
        setPhase(hover.phase)
      }, railHoverDelayMs)
    }
    setPhase(hover.phase)
  }

  // Any click, key or scroll puts it away, and so does the window going to the back.
  useEffect(() => {
    if (!isActive) return
    const dismiss = () => {
      hover.dismiss()
      setPhase(hover.phase)
    }
    const names = ['pointerdown', 'keydown', 'wheel', 'blur'] as const
    for (const name of names) window.addEventListener(name, dismiss, { capture: true, passive: true })
    return () => names.forEach((name) => window.removeEventListener(name, dismiss, { capture: true }))
  }, [hover, isActive])
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current)
    },
    []
  )

  const contact = enabled && phase.kind === 'showing' ? contactOf(phase.id) : undefined
  const card: ReactNode = contact ? <RailHoverCard key={contact.id} contact={contact} members={membersOf(contact)} fadesIn={hover.fadesIn} /> : null
  const handlers = enabled
    ? {
        onPointerMove: (event: PointerEvent) => {
          // A button held down is a drag on its way, or a click; a finger has nothing to rest.
          if (event.pointerType !== 'mouse' || event.buttons !== 0) return
          const row = (event.target as Element).closest<HTMLElement>('[data-contact-id]')
          point(document.hasFocus() ? (row?.dataset.contactId ?? null) : null)
        },
        onPointerLeave: () => point(null)
      }
    : {}
  return { handlers, card }
}

/** On a solid surface a step above a reply's bubble, so the conversation behind never shows through the words. */
function RailHoverCard({ contact, members, fadesIn }: { contact: Contact; members: Contact[]; fadesIn: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  const [place, setPlace] = useState<{ x: number; y: number } | null>(null)
  const line = previewText(contact)
  useLayoutEffect(() => {
    const card = ref.current
    const tile = document.querySelector(`[data-contact-id="${CSS.escape(contact.id)}"]`)
    if (card && tile) setPlace(railCardPlace(card.getBoundingClientRect(), tile.getBoundingClientRect(), { width: window.innerWidth, height: window.innerHeight }))
  }, [contact.id, contact.name, line])
  return createPortal(
    <div
      ref={ref}
      aria-hidden="true"
      data-slot="rail-hover-card"
      className={cn(
        'pointer-events-none fixed top-0 left-0 z-40 flex w-max flex-col gap-1 rounded-[9px] border border-ink/12 bg-floating px-3 py-2.5 shadow-[0_2px_8px_rgb(0_0_0/0.12)]',
        // `duration-120` would time a transition too, and the card would fly in from the corner it is measured in.
        fadesIn && place && 'motion-safe:animate-in motion-safe:animation-duration-120 motion-safe:fade-in motion-safe:slide-in-from-left-1'
      )}
      style={{ maxWidth: `min(${railCard.mostWidth}px, calc(100vw - ${2 * railCard.margin}px))`, left: place?.x, top: place?.y, visibility: place ? undefined : 'hidden' }}
    >
      <span className="flex min-w-0 items-center gap-[7px]">
        <ContactAvatar contact={contact} members={members} size={18} showsStatus={false} />
        <span className="truncate text-[13px] font-medium text-ink">{contact.name}</span>
      </span>
      {line && <span className="line-clamp-2 text-[13px] text-secondary-ink">{line}</span>}
    </div>,
    document.body
  )
}
