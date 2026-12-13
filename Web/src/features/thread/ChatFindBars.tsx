/**
 * Port of UsualUI/Thread/ChatFindBars.swift and ChatFinder.swift's `FindMark`: what sits under the
 * chat's name, over the conversation: the find bar, the way back from a quote, a note that a jump
 * couldn't happen, and the pinned messages. Chats and rooms alike.
 */
import { ChevronDown, ChevronUp, CornerLeftDown, Pin, PinOff, Search, X } from 'lucide-react'
import { type ReactNode, useEffect, useRef, useSyncExternalStore } from 'react'
import { announce } from '@/components/announce'
import { IconButton } from '@/components/IconButton'
import { type ChatFinder, useChatFinder } from '@/features/thread/chatFinder'
import { useBarsInset, useFindHighlights } from '@/features/thread/findHighlights'
import { chatKeeps } from '@/model/chat/chatKeeps'
import type { PinnedMessage } from '@/model/chat/pinnedMessage'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'

/** A bar in the margin beside a message Find matched: solid for the one shown, paler for the rest. Its own component, so a new query redraws these and not the messages. */
export function FindMarkBar({ item }: { item: number }) {
  const finder = useChatFinder()
  const mark = useSyncExternalStore(finder?.subscribe ?? noSubscribe, () => finder?.mark(item) ?? null)
  if (!mark) return null
  return (
    <span
      aria-hidden="true"
      className={mark === 'current' ? 'pointer-events-none absolute top-1 bottom-1 -left-2.5 w-1 rounded-full bg-found-border max-[699.98px]:-left-2' : 'pointer-events-none absolute top-1 bottom-1 -left-2.5 w-[3px] rounded-full bg-found-border/45 max-[699.98px]:-left-2'}
    />
  )
}

const noSubscribe = () => () => undefined

export function ChatFindingBars({ gateway, contactId, isRoom }: { gateway: GatewayModel; contactId: string; isRoom: boolean }) {
  const finder = useModel(useChatFinder())
  const keeps = useModel(chatKeeps(gateway))
  const pins = keeps.pins(contactId)
  const pinCount = pins.length
  useEffect(() => {
    finder?.resetPinShown()
  }, [finder, pinCount])
  if (!finder) return null
  const shown = finder.isFinding || finder.back !== null || finder.notice !== null || pins.length > 0
  if (!shown) return null
  return (
    <Bars finder={finder}>
      {finder.isFinding && <FindBar finder={finder} isRoom={isRoom} partial={!finder.hasAll()} />}
      {finder.back !== null && <BackFromQuote finder={finder} />}
      {finder.notice && (
        <p role="status" className="overlay-in pointer-events-auto rounded-full bg-floating px-3 py-1.5 text-[12.5px] text-secondary-ink shadow-float">
          {finder.notice}
        </p>
      )}
      {pins.length > 0 && (
        <PinnedBar
          finder={finder}
          pins={pins}
          unpin={(pin) => {
            keeps.setPins(
              contactId,
              keeps.pins(contactId).filter((other) => other !== pin)
            )
            announce('Unpinned')
          }}
        />
      )}
    </Bars>
  )
}

/** Where the bars sit, over the conversation's top: its first lines start below them, and Find marks the words it found in it. */
function Bars({ finder, children }: { finder: ChatFinder; children: ReactNode }) {
  const bars = useRef<HTMLDivElement>(null)
  useBarsInset(bars)
  useFindHighlights(finder, bars)
  return (
    <div ref={bars} className="pointer-events-none absolute inset-x-0 top-1.5 z-10 flex justify-center px-5 max-[699.98px]:px-3">
      <div className="flex w-full max-w-[560px] flex-col items-center gap-1.5">{children}</div>
    </div>
  )
}

/** Find in the open chat: the words, how many messages hold them, and the way through them. Return goes further back, ⇧Return forward; Escape or Done closes it. */
function FindBar({ finder, isRoom, partial }: { finder: ChatFinder; isRoom: boolean; partial: boolean }) {
  const field = useRef<HTMLInputElement>(null)
  const title = isRoom ? 'Find in this room' : 'Find in this chat'
  const requests = finder.focusRequests
  useEffect(() => {
    field.current?.focus()
    field.current?.select()
  }, [requests])
  const count = finder.countText
  const none = finder.matches.length === 0
  return (
    <div role="search" aria-label={title} className="overlay-in pointer-events-auto flex w-full flex-col items-center gap-1">
      <div className="flex h-[34px] w-full items-center gap-1 rounded-full bg-floating pr-2.5 pl-3 text-[13px] text-ink shadow-float">
        <Search className="size-3.5 shrink-0 text-secondary-ink" aria-hidden="true" />
        <input
          ref={field}
          value={finder.query}
          placeholder={title}
          aria-label={title}
          aria-description={count || undefined}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          enterKeyHint="search"
          onChange={(event) => finder.setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault()
              event.stopPropagation()
              finder.close()
            } else if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
              event.preventDefault()
              finder.step(event.shiftKey ? -1 : 1)
            } else if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 'g') {
              // ⌘G and ⇧⌘G while the field has the keyboard, as in a find bar.
              event.preventDefault()
              finder.step(event.shiftKey ? -1 : 1)
            }
          }}
          className="h-full min-w-0 flex-1 bg-transparent outline-none placeholder:text-secondary-ink"
        />
        <span aria-hidden="true" className="shrink-0 text-[12px] text-secondary-ink tabular-nums">
          {count}
        </span>
        <span role="status" className="sr-only">
          {count}
        </span>
        <IconButton label="Earlier Match" icon={ChevronUp} size={26} look="plain" disabled={none} onClick={() => finder.step(1)} />
        <IconButton label="Later Match" icon={ChevronDown} size={26} look="plain" disabled={none} onClick={() => finder.step(-1)} />
        <button type="button" onClick={() => finder.close()} className="ml-1 cursor-pointer rounded-full px-1.5 text-[13px] font-medium text-ink outline-none hover:text-secondary-ink focus-visible:ring-[3px] focus-visible:ring-ring/50">
          Done
        </button>
      </div>
      {partial && <p className="rounded-full bg-floating/90 px-2.5 py-0.5 text-[11.5px] text-secondary-ink">Finds only the messages loaded in this browser.</p>}
    </div>
  )
}

/** After following a quote: back to your message that quoted it, or × to stay. */
function BackFromQuote({ finder }: { finder: ChatFinder }) {
  return (
    <div role="group" aria-label={finder.backLabel} className="overlay-in pointer-events-auto flex h-[30px] items-center rounded-full bg-floating text-ink shadow-float">
      <button type="button" onClick={() => finder.goBack()} className="flex h-full cursor-pointer items-center gap-1.5 rounded-l-full pr-1 pl-3 text-[12.5px] font-medium outline-none hover:bg-selection focus-visible:ring-[3px] focus-visible:ring-ring/50">
        <CornerLeftDown className="size-3.5" aria-hidden="true" />
        {finder.backLabel}
      </button>
      <button type="button" aria-label="Stay here" title="Stay here" onClick={() => finder.dropBack()} className="flex h-full cursor-pointer items-center rounded-r-full pr-2.5 pl-1.5 outline-none hover:bg-selection focus-visible:ring-[3px] focus-visible:ring-ring/50">
        <X className="size-3 stroke-[3]" aria-hidden="true" />
      </button>
    </div>
  )
}

/** The messages you pinned in this chat, one at a time, the last pinned first. A click shows it and moves on to the next, so clicking again goes through them all; the pin unpins the one shown. */
function PinnedBar({ finder, pins, unpin }: { finder: ChatFinder; pins: PinnedMessage[]; unpin: (pin: PinnedMessage) => void }) {
  const order = [...pins].reverse()
  const index = Math.min(finder.pinShown, order.length - 1)
  const pin = order[index]
  const heading = order.length > 1 ? `Pinned ${index + 1} of ${order.length}` : 'Pinned'
  return (
    <div role="group" aria-label={heading} className="overlay-in pointer-events-auto flex w-full items-center gap-1.5 rounded-[14px] bg-floating py-[5px] pr-1.5 pl-3 shadow-float">
      <button
        type="button"
        aria-description={order.length > 1 ? 'Shows it, then the next pin' : 'Shows it in the conversation'}
        onClick={() => {
          finder.goToPin(pin)
          finder.showNextPin(order.length)
        }}
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-[10px] text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        <Pin className="size-3 shrink-0 fill-found-border text-found-border" aria-hidden="true" />
        <span className="flex min-w-0 flex-col">
          <span className="text-[11px] font-semibold text-secondary-ink">{heading}</span>
          <span className="truncate text-[12.5px] text-ink">
            {pin.author}: {pin.excerpt}
          </span>
        </span>
      </button>
      <IconButton label="Unpin" icon={PinOff} size={26} look="plain" onClick={() => unpin(pin)} />
    </div>
  )
}
