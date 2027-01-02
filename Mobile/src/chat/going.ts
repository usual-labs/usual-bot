/**
 * What you shared from another app, or a voice note, on its way: yours at the end of its chat from the moment it
 * opens, until the gateway has it. It doesn't go through the message box: that looked as though it
 * waited for you to press Send, and what you were writing there had to step aside.
 */
import { uuid } from '@/gateway/json'
import { Observable } from '@/model/observable'
import type { PhoneAttachment } from '../composer/attached'

export interface Going {
  id: string
  text: string
  files: readonly PhoneAttachment[]
  /** The chat is there and takes it now; before that it waits for the gateway. */
  isSending: boolean
}

/** What counts what you've sent: a chat or a room. */
interface Counts {
  sends: number
}

class GoingOut extends Observable {
  private readonly byChat = new Map<string, readonly Going[]>()
  /** Where the chat's count stood as each was handed over: one more, and the chat shows it itself. */
  private readonly handed = new Map<string, { chat: Counts; sends: number }>()

  of(chat: string): readonly Going[] {
    const all = this.byChat.get(chat)
    if (!all) return none
    const left = all.filter(({ id }) => {
      const at = this.handed.get(id)
      return !at || at.chat.sends === at.sends
    })
    return left.length === all.length ? all : left
  }

  start(chat: string, text: string, files: readonly PhoneAttachment[]): string {
    const id = uuid()
    this.byChat.set(chat, [...(this.byChat.get(chat) ?? none), { id, text, files, isSending: false }])
    this.changed()
    return id
  }

  /** `to` takes it from here. */
  hand(chat: string, id: string, to: Counts) {
    this.handed.set(id, { chat: to, sends: to.sends })
    this.byChat.set(
      chat,
      this.of(chat).map((going) => (going.id === id ? { ...going, isSending: true } : going))
    )
    this.changed()
  }

  /** It went, or it's in the message box to try again. */
  end(chat: string, id: string) {
    const left = (this.byChat.get(chat) ?? none).filter((going) => going.id !== id)
    this.handed.delete(id)
    if (left.length === 0) this.byChat.delete(chat)
    else this.byChat.set(chat, left)
    this.changed()
  }
}

const none: readonly Going[] = []
export const goingOut = new GoingOut()
