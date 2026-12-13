/**
 * Port of main's PR #167 (ConversationScroll.swift's `NewMessagesPill`, ConversationViewport.swift's
 * `received` and `dismissNew`): back to the newest message with a count of what others sent while
 * you read further up, as in Grok's app. The × leaves you where you are and puts the plain way back
 * in its place. Chats and rooms alike: Bots, room members and routines count; your own messages
 * don't.
 */
import { ArrowDown, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Tip } from '@/components/ui/tooltip'
import type { TranscriptItem } from '@/model/chat/transcriptItem'

/** A message someone else wrote, which the pill counts while you read further up. */
export function isFromOthers(item: TranscriptItem): boolean {
  const kind = item.content.kind
  return kind === 'assistant' || kind === 'member' || kind === 'routine' || kind === 'botMessage'
}

/** How many of the conversation's messages came from others. */
export function receivedCount(items: readonly TranscriptItem[]): number {
  let count = 0
  for (const item of items) if (isFromOthers(item)) count++
  return count
}

/**
 * The pill's count. While you're at the end nothing is new; once you leave it, each message from
 * others counts. Another load holds other messages, so it counts none as new.
 */
export class NewBelowCounter {
  count = 0
  private seen: number
  private load: number

  constructor(received: number, load: number) {
    this.seen = received
    this.load = load
  }

  /** The messages from others now, in transcript load `load`, and whether you're at the end. */
  update(received: number, load: number, atEnd: boolean) {
    if (atEnd || load !== this.load) {
      this.seen = received
      this.load = load
      this.count = 0
      return
    }
    this.count = Math.max(received - this.seen, 0)
  }

  /** The pill's ×: what came stays below, but you don't want to be told about it. */
  dismiss(received: number) {
    this.seen = received
    this.count = 0
  }
}

export function useNewBelow(received: number, load: number, atEnd: boolean): { count: number; dismiss: () => void } {
  const counter = useRef<NewBelowCounter | null>(null)
  counter.current ??= new NewBelowCounter(received, load)
  const [count, setCount] = useState(0)
  useEffect(() => {
    counter.current!.update(received, load, atEnd)
    setCount(counter.current!.count)
  }, [received, load, atEnd])
  return {
    count,
    dismiss: () => {
      counter.current!.dismiss(received)
      setCount(0)
    }
  }
}

export function newMessagesText(count: number): string {
  return count === 1 ? '1 new message' : `${count} new messages`
}

/** Blue, as the NEW line: click it to go down to them, or its × to keep reading where you are. */
export function NewMessagesPill({ count, onJump, onDismiss }: { count: number; onJump: () => void; onDismiss: () => void }) {
  const text = newMessagesText(count)
  return (
    <div role="group" aria-label={text} className="pointer-events-auto flex h-[26px] items-center rounded-full bg-new-pill text-on-color shadow-float">
      <Tip text="Jump to latest message">
        <button
          type="button"
          aria-label={`Jump to latest message, ${text}`}
          onClick={onJump}
          className="flex h-full cursor-pointer items-center gap-1 rounded-l-full pr-1 pl-2.5 text-[12px] font-medium outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          <ArrowDown className="size-3 stroke-[2.5]" aria-hidden="true" />
          {text}
        </button>
      </Tip>
      <Tip text="Dismiss">
        <button
          type="button"
          aria-label="Dismiss new messages"
          onClick={onDismiss}
          className="flex h-full cursor-pointer items-center rounded-r-full pr-2.5 pl-0.5 opacity-80 outline-none hover:opacity-100 focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          <X className="size-3 stroke-[3]" aria-hidden="true" />
        </button>
      </Tip>
    </div>
  )
}
