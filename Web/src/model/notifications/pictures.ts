/**
 * A message's notification wears the Bot's picture and name. The picture is never in a push: the app draws
 * its own. Drawing needs a page, so the shell gives `draw` (components/avatar/botPicture.ts).
 */
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'

/** Draws a Bot as its avatar shows, as a PNG data URL; `null` when this app can't. */
export type DrawBot = (bot: Contact, own: string | null) => Promise<string | null>

export class NotificationPictures {
  draw: DrawBot | null = null

  /** The picture of `contact`, or of the Bot `sender` in a room. */
  async of(model: GatewayModel, contact: Contact, sender?: string): Promise<string | null> {
    const bot = contact.kind === 'agent' ? contact : sender === undefined ? null : model.contact(sender)
    if (!bot || !this.draw) return null
    return this.draw(bot, model.pictures.url(bot.id)).catch(() => null)
  }
}
