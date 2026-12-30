/** Starting a side chat, from + in the side pane or from a message, and what's said when one couldn't. */
import { toast } from 'sonner'
import { composerState } from '@/features/composer/composerState'
import { tabPath } from '@/features/shell/navigation'
import { openInOwnWindow } from '@/features/shell/ownWindows'
import { describeError } from '@/gateway/errors'
import { isOwnWindow } from '@/lib/ownWindow'
import type { Contact } from '@/model/contact'
import type { DraftQuote } from '@/model/drafts'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { panesOf } from '@/model/pane/panes'

export const sideChatFailed = (title: string) => (error: unknown) => void toast.error(title, { description: describeError(error) })

/** Opens a new side chat beside `bot`'s chat, with `quote` waiting in its box. */
export function startSideChat(gateway: GatewayModel, bot: Contact, quote?: DraftQuote) {
  if (gateway.sideChats.isStarting(bot.id)) return
  // A long chat takes Hermes a moment to copy.
  let note: string | number | undefined
  const slow = setTimeout(() => (note = toast.loading('Starting a side chat…')), 700)
  gateway.sideChats
    .start(bot, quote?.excerpt)
    .then((chat) => {
      if (quote) composerState(gateway.id, chat.id).reply(gateway.drafts, quote)
      const tab = { kind: 'sideChat', id: chat.id } as const
      // By the Bot and not the chat on screen, which may be another by now.
      if (isOwnWindow()) openInOwnWindow(tabPath(gateway.id, bot.id, tab))
      else panesOf(gateway).open(bot.id, tab)
    }, sideChatFailed('Couldn’t start a side chat'))
    .finally(() => {
      clearTimeout(slow)
      if (note !== undefined) toast.dismiss(note)
    })
}
