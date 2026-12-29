/** The chat or room a message is in, for what its rows do without each being handed it. */
import { createContext, useContext } from 'react'
import type { ChatFinder } from '@/features/thread/chatFinder'
import type { MessageActions } from '@/features/thread/messageActions'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { Observable } from '@/model/observable'
import type { RoomThread } from '@/model/rooms/RoomThread'

export interface Place {
  gateway: GatewayModel
  /** The Bot or the room. */
  contact: Contact
  thread: ChatThread | null
  room: RoomThread | null
  actions: MessageActions
  finder: ChatFinder
  marks: Marks
}

export const PlaceContext = createContext<Place | null>(null)

export function usePlace(): Place {
  const place = useContext(PlaceContext)
  if (!place) throw new Error('A message is drawn outside a chat')
  return place
}

/** The message a jump went to, apart from the messages: a jump doesn't draw them again. */
export class Marks extends Observable {
  /** Lit, for a moment. */
  found: number | null = null
  /** After it's no longer lit: a folded line that holds it stays open. */
  last: number | null = null
  private ends: ReturnType<typeof setTimeout> | null = null

  /** `isLit`: not for the match Find shows (`ChatFinder.outlines`). */
  find(item: number, isLit: boolean) {
    if (this.ends) clearTimeout(this.ends)
    this.found = isLit ? item : null
    this.last = item
    this.ends = setTimeout(() => {
      this.found = null
      this.changed()
    }, 2_500)
    this.changed()
  }

  dispose() {
    if (this.ends) clearTimeout(this.ends)
  }
}
