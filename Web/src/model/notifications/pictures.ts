/**
 * Port of HermesKit/Push/NotificationPictures.swift: a message's notification wears the Bot's
 * picture and name. The picture is never in a push: this browser draws its own, and keeps them for
 * the service worker (sw.js), which shows pushes while no page is open.
 *
 * Drawing needs a page, so the shell gives `draw` (components/avatar/botPicture.ts).
 */
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { stateCache } from '@/model/notifications/shelf'

/** Draws a Bot as its avatar shows, as a PNG data URL; `null` when this browser can't. */
export type DrawBot = (bot: Contact, own: string | null) => Promise<string | null>

/** What sw.js reads for one gateway: each Bot's name and picture, by contact ID. */
export type KeptPictures = Record<string, { name: string; picture: string }>

export const picturesURL = (gatewayId: string) => `/__usualbot/pictures/${encodeURIComponent(gatewayId)}`

export class NotificationPictures {
  draw: DrawBot | null = null
  private kept = ''
  private keeping: Promise<void> = Promise.resolve()

  /** The picture of `contact`, or of the Bot `sender` in a room. */
  async of(model: GatewayModel, contact: Contact, sender?: string): Promise<string | null> {
    const bot = contact.kind === 'agent' ? contact : sender === undefined ? null : model.contact(sender)
    if (!bot || !this.draw) return null
    return this.draw(bot, model.pictures.url(bot.id)).catch(() => null)
  }

  /** Draws and keeps every Bot of `model` for sw.js, when a name or a look changed since. One pass at a time. */
  keep(model: GatewayModel, look: string): Promise<void> {
    const { draw } = this
    const bots = [...model.contacts, ...model.hiddenBots].filter((contact) => contact.kind === 'agent')
    const signature = JSON.stringify([model.id, look, bots.map((bot) => [bot.id, bot.name, bot.tint, model.pictures.url(bot.id)?.length ?? 0])])
    if (!draw || bots.length === 0 || signature === this.kept || typeof caches === 'undefined') return this.keeping
    this.kept = signature
    this.keeping = this.keeping.then(async () => {
      const drawn: KeptPictures = {}
      for (const bot of bots) {
        const picture = await draw(bot, model.pictures.url(bot.id)).catch(() => null)
        if (picture) drawn[bot.id] = { name: bot.name, picture }
      }
      const cache = await caches.open(stateCache).catch(() => null)
      await cache?.put(picturesURL(model.id), new Response(JSON.stringify(drawn), { headers: { 'content-type': 'application/json' } })).catch(() => undefined)
    })
    return this.keeping
  }

  /** Signed out of it: its Bots' pictures go with the rest. */
  static async forget(gatewayId: string) {
    if (typeof caches === 'undefined') return
    const cache = await caches.open(stateCache).catch(() => null)
    await cache?.delete(picturesURL(gatewayId)).catch(() => undefined)
  }
}
