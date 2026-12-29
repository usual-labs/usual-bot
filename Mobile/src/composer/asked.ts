/** Asking to reply: the quote goes in the chat's box, which lights it and brings the keyboard. */
import { composerState } from '@/features/composer/composerState'
import type { DraftQuote } from '@/model/drafts'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { Observable } from '@/model/observable'

/** Counted, because asking for one that's waiting already adds none. */
export interface Ask {
  count: number
  quote: DraftQuote | null
}

const never: Ask = { count: 0, quote: null }

class Asks extends Observable {
  private readonly byChat = new Map<string, Ask>()

  of(chat: string): Ask {
    return this.byChat.get(chat) ?? never
  }

  note(chat: string, quote: DraftQuote) {
    this.byChat.set(chat, { count: this.of(chat).count + 1, quote })
    this.changed()
  }
}

export const asks = new Asks()

export function replyWith(gateway: GatewayModel, chat: string, quote: DraftQuote) {
  asks.note(chat, quote)
  composerState(gateway.id, chat).reply(gateway.drafts, quote)
}
