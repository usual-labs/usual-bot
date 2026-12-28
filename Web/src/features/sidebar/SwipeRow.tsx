/**
 * Port of UsualUI/Contacts/SidebarSwipes.swift: a phone row's swipe actions, the same choices as its
 * menu. Read or Unread from the leading edge, which a full swipe does at once; Hide, Snooze (or
 * Bring Back) and Pin from the trailing one, which never takes a full swipe. Hide asks nothing, as
 * in the menu, and Settings › General lists the Bot to show again. Touch only: a mouse or a screen
 * reader has the same choices in the row's menu.
 */
import type { LucideIcon } from 'lucide-react'
import { EyeOff, Mail, MailOpen, Moon, Pin, PinOff, Sunrise } from 'lucide-react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { announce } from '@/components/announce'
import { useDismissal } from '@/components/dismissal'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import type { ShellUI } from '@/features/shell/ShellContext'
import { type Contact, hasUnread } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { snoozeEnd, snoozeLengths, snoozesOf } from '@/model/sidebar/snoozes'
import { snoozeChoice, snoozedUntilWords } from '@/model/sidebar/snoozeWording'
import { markRoomRead } from '@/model/sidebar/unread'
import { cn } from '@/lib/utils'
import { isDesktop } from '@/lib/desktop'

export interface SwipeAction {
  label: string
  icon: LucideIcon
  /** The fill behind it, as iOS tints them. */
  tint: string
  run: () => void
}

export interface Swipes {
  leading: SwipeAction | null
  trailing: SwipeAction[]
}

const actionWidth = 74
/** Past this, a leading swipe does its action as you let go. */
const fullSwipe = 150

/** The swipes of a phone row in the chat list. */
export function rowSwipes(gateway: GatewayModel, contact: Contact, shell: Pick<ShellUI, 'showDialog'>, hide: (() => void) | null): Swipes {
  const snoozes = snoozesOf(gateway)
  let leading: SwipeAction | null = null
  if (hasUnread(contact)) {
    leading = {
      label: 'Read',
      icon: MailOpen,
      tint: 'bg-new-line',
      run: () => (contact.kind === 'agent' ? gateway.markRead(contact) : markRoomRead(gateway, contact.id))
    }
  } else if (contact.kind === 'agent') {
    leading = {
      label: 'Unread',
      icon: Mail,
      tint: 'bg-new-line',
      run: () => {
        gateway.markUnread(contact)
        announce('Marked as unread')
      }
    }
  }
  const trailing: SwipeAction[] = []
  if (hide) trailing.push({ label: 'Hide', icon: EyeOff, tint: 'bg-secondary-ink', run: hide })
  if (contact.snoozedUntil !== undefined) {
    trailing.push({
      label: 'Bring Back',
      icon: Sunrise,
      tint: 'bg-indigo-500',
      run: () => {
        snoozes.wake(contact.id)
        announce(`${contact.name} is back`)
      }
    })
  } else if (!contact.isPinned) {
    trailing.push({ label: 'Snooze', icon: Moon, tint: 'bg-indigo-500', run: () => shell.showDialog((close) => <SnoozeDialog gateway={gateway} contact={contact} close={close} />) })
  }
  if (contact.snoozedUntil === undefined) {
    trailing.push(
      contact.isPinned
        ? { label: 'Unpin', icon: PinOff, tint: 'bg-orange-500', run: () => gateway.sections.setPinned(false, contact) }
        : { label: 'Pin', icon: Pin, tint: 'bg-orange-500', run: () => gateway.sections.setPinned(true, contact) }
    )
  }
  return { leading, trailing }
}

/** Snooze's lengths, asked for after a swipe (`snoozeDialog`). */
function SnoozeDialog({ gateway, contact, close }: { gateway: GatewayModel; contact: Contact; close: () => void }) {
  const { dismiss, dialog, content } = useDismissal(close)
  return (
    <Dialog {...dialog}>
      <DialogContent {...content} className="bg-floating shadow-float sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Snooze {contact.name}</DialogTitle>
          <DialogDescription>It leaves the list until then, or until it needs you. {isDesktop ? 'Snoozes stay on this Mac.' : 'Snoozes stay in this browser.'}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2">
          {snoozeLengths.map((length) => (
            <Button
              key={length}
              variant="secondary"
              onClick={() => {
                snoozesOf(gateway).snooze(contact.id, length)
                announce(`${contact.name} snoozed ${snoozedUntilWords(snoozeEnd(length, Date.now()))}`)
                dismiss()
              }}
            >
              {snoozeChoice(length)}
            </Button>
          ))}
          <Button variant="ghost" onClick={close}>
            Cancel
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

/** A row that slides to show its swipe actions. */
export function SwipeRow({ swipes, children }: { swipes: Swipes; children: ReactNode }) {
  const [offset, setOffset] = useState(0)
  const [dragging, setDragging] = useState(false)
  const start = useRef<{ x: number; y: number; from: number; sliding: boolean | null } | null>(null)
  const moved = useRef(false)
  const row = useRef<HTMLDivElement>(null)
  const trailingWidth = swipes.trailing.length * actionWidth
  const leadingWidth = swipes.leading ? actionWidth : 0

  // Open, a tap anywhere else closes it.
  useEffect(() => {
    if (offset === 0 || dragging) return
    const close = (event: PointerEvent) => {
      if (!row.current?.contains(event.target as Node)) setOffset(0)
    }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [offset, dragging])

  const run = (action: SwipeAction) => {
    setOffset(0)
    action.run()
  }

  return (
    <div ref={row} className="relative overflow-hidden">
      {offset > 0 && swipes.leading && (
        <div className={cn('absolute inset-y-0 left-0 flex', swipes.leading.tint)} style={{ width: Math.max(offset, leadingWidth) }}>
          <ActionButton action={swipes.leading} onRun={run} />
        </div>
      )}
      {offset < 0 && (
        <div className="absolute inset-y-0 right-0 flex" style={{ width: Math.max(-offset, trailingWidth) }}>
          {swipes.trailing.map((action) => (
            <div key={action.label} className={cn('flex flex-1', action.tint)}>
              <ActionButton action={action} onRun={run} />
            </div>
          ))}
        </div>
      )}
      <div
        className={cn('relative bg-window', !dragging && 'motion-safe:transition-transform motion-safe:duration-200')}
        style={{ transform: offset ? `translateX(${offset}px)` : undefined, touchAction: 'pan-y' }}
        onPointerDown={(event) => {
          if (event.pointerType !== 'touch') return
          start.current = { x: event.clientX, y: event.clientY, from: offset, sliding: null }
          moved.current = false
        }}
        onPointerMove={(event) => {
          const begun = start.current
          if (!begun) return
          const dx = event.clientX - begun.x
          const dy = event.clientY - begun.y
          if (begun.sliding === null) {
            if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return
            begun.sliding = Math.abs(dx) > Math.abs(dy)
            if (begun.sliding) {
              event.currentTarget.setPointerCapture(event.pointerId)
              setDragging(true)
            }
          }
          if (!begun.sliding) return
          moved.current = true
          const next = begun.from + dx
          const most = swipes.leading ? fullSwipe + 40 : 0
          setOffset(Math.max(Math.min(next, most), -trailingWidth - 24))
        }}
        onPointerUp={() => {
          const begun = start.current
          start.current = null
          if (!begun?.sliding) return
          setDragging(false)
          if (offset >= fullSwipe && swipes.leading) return run(swipes.leading)
          if (offset > leadingWidth / 2 && swipes.leading) return setOffset(leadingWidth)
          if (offset < -trailingWidth / 2 && trailingWidth) return setOffset(-trailingWidth)
          setOffset(0)
        }}
        onPointerCancel={() => {
          start.current = null
          setDragging(false)
          setOffset(0)
        }}
        // A swipe isn't a tap: the row doesn't open.
        onClickCapture={(event) => {
          if (!moved.current && offset === 0) return
          event.preventDefault()
          event.stopPropagation()
          moved.current = false
          if (offset !== 0) setOffset(0)
        }}
      >
        {children}
      </div>
    </div>
  )
}

function ActionButton({ action, onRun }: { action: SwipeAction; onRun: (action: SwipeAction) => void }) {
  const Icon = action.icon
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-hidden="true"
      onClick={() => onRun(action)}
      className="flex flex-1 cursor-pointer flex-col items-center justify-center gap-1 text-[12px] font-medium text-on-color"
    >
      <Icon className="size-5" aria-hidden="true" />
      {action.label}
    </button>
  )
}
