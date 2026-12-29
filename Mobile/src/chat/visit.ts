/** What being in a chat or a room takes: it's read, a message can be gone to, and its cards keep their place. */
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ChatFinder, useFinderLoaded } from '@/features/thread/chatFinder'
import { type MessageRef, messageRefItemId } from '@/model/links/messageRef'
import type { FindEarlier } from '@/model/chat/threadEarlier'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { Marks } from './place'

/**
 * On screen, what comes here is read. `opened` runs once a visit, as soon as there's something to
 * show and before it's drawn: it places the NEW line, which says where the list opens, and may give
 * a message to go to. A second call would take the line away.
 */
export function useVisit(gateway: GatewayModel, id: string, isReady: boolean, opened: () => number | string | null | void) {
  const [visit, setVisit] = useState<{ item: number | null } | null>(null)
  useLayoutEffect(() => {
    gateway.setVisibleContact(id)
    return () => gateway.setVisibleContact(null)
  }, [gateway, id])
  useLayoutEffect(() => {
    if (!isReady || visit !== null) return
    const item = opened()
    setVisit({ item: item === null || item === undefined ? null : Number(item) })
    // Once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isReady, visit])
  return { isOpen: visit !== null, returnTo: visit?.item ?? null }
}

/** The chat's finder: Find, quotes, pins, and any jump. `hasAll`: nothing earlier is still to load; `reach` gets to what is. */
export function useChatFinder(id: string, items: readonly TranscriptItem[], hasAll: () => boolean, reach: FindEarlier | null = null): { finder: ChatFinder; marks: Marks } {
  const [{ finder, marks }] = useState(() => ({ finder: new ChatFinder(), marks: new Marks() }))
  useModel(finder)
  // Not observed: the finder asks when it finds or jumps.
  finder.items = () => items
  finder.hasAll = hasAll
  finder.reach = reach
  useEffect(() => finder.itemsChanged(), [finder, items])
  useFinderLoaded(id, finder)
  useEffect(
    () => () => {
      finder.dispose()
      marks.dispose()
    },
    [finder, marks]
  )
  return { finder, marks }
}

/** Where to go next: what a link or search named, then what the finder asks for, then the message the chat was marked unread from. */
export function useTarget({ finder, items, item, link, returnTo, isWhole, taken }: { finder: ChatFinder; items: readonly TranscriptItem[]; item: number | undefined; link: MessageRef | undefined; returnTo: number | null; /** It's loaded: anything else is among the older messages, which the finder gets to. */ isWhole: boolean; taken: () => void }): { target: number | null; onJumped: () => void } {
  const [hasReturned, setHasReturned] = useState(false)
  const linked = link ? messageRefItemId(link, items) : null
  const missing = useRef(taken)
  missing.current = () => {
    finder.say('That message is no longer here.')
    taken()
  }
  useEffect(() => {
    if (!link || linked !== null || !isWhole) return
    let isOver = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const giveUpSoon = () => {
      timer = setTimeout(() => missing.current(), 2_500)
    }
    const older = finder.reach?.((items) => messageRefItemId(link, items), { since: link.kind === 'time' ? link.at : null, stopped: () => isOver })
    if (older) void older.then((found) => found === null && !isOver && giveUpSoon())
    else giveUpSoon()
    return () => {
      isOver = true
      clearTimeout(timer)
    }
  }, [finder, link, linked, isWhole])
  const back = hasReturned ? null : returnTo
  return {
    target: item ?? linked ?? finder.jump ?? back,
    onJumped: () => {
      if (item !== undefined || linked !== null) taken()
      else if (finder.jump !== null) finder.jumpTaken()
      else setHasReturned(true)
    }
  }
}

/** The newest message when the cards came: they stay under it, and what you say next comes after them. */
export function useCardsAfter(hasCards: boolean, items: readonly TranscriptItem[], load: number): number | null {
  const last = items.at(-1)?.id ?? -1
  const [after, setAfter] = useState({ hasCards, load, item: hasCards ? last : null })
  if (after.hasCards !== hasCards || after.load !== load) setAfter({ hasCards, load, item: hasCards ? last : null })
  return hasCards ? after.item : null
}
