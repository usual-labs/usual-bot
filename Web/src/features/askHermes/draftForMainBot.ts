/** Port of HermesKit/Stores/AppModel+NeedsYou.swift's `draftForMainBot(_:)`. */
import { askHermes } from '@/features/askHermes/askHermes'
import { isMainBot } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'

/**
 * Puts `message` in the main Bot's message box, after anything typed there, and opens its chat, for
 * you to read and send: nothing goes, and nothing runs. With no main Bot in the sidebar, it opens Ask
 * Hermes on the message instead.
 */
export function draftForMainBot(gateway: GatewayModel, message: string) {
  const bot = gateway.contacts.find(isMainBot)
  if (!bot) return askHermes({ message, isPrepared: true })
  gateway.drafts.append(bot.id, message)
  gateway.requestChat(bot.id)
}
