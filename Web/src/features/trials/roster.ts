/**
 * Who there is to message, for what macOS shows of the app outside it (HermesKit's `ShareTargets`
 * and `GlanceStore`): the Share menu's list, Shortcuts' choices and the widget's pictures. An
 * extension can't reach the gateway or draw a Bot, so the app leaves both in the folder they share.
 */
import { agentTint } from '@/components/avatar/avatarStyle'
import { drawBotPicture } from '@/components/avatar/botPicture'
import type { AppModel } from '@/model/AppModel'
import { mostMessagedFirst, savedRanking } from '@/model/share/shareRanking'
import type { DesktopPictures, DesktopRoster } from '@shared/desktopTrials'

const signedOut: DesktopRoster = { signedIn: false, gateway: '', gatewayName: null, chats: [], often: [] }

/** `#rrggbb`: SwiftUI reads no other kind here. */
export function hexOf(color: string): string {
  const parts = /^rgb\((\d+)[ ,]+(\d+)[ ,]+(\d+)/.exec(color)
  return parts ? `#${parts.slice(1, 4).map((part) => Number(part).toString(16).padStart(2, '0')).join('')}` : '#808080'
}

/** `null` while the gateway's Bots haven't come: the last list stays. */
export function rosterOf(app: AppModel): DesktopRoster | null {
  const gateway = app.active
  if (!gateway) return app.signedIn.length > 0 ? null : signedOut
  const contacts = gateway.orderedContacts
  if (contacts.length === 0) return null
  return {
    signedIn: true,
    gateway: gateway.id,
    gatewayName: app.signedIn.length > 1 ? gateway.summary.name : null,
    chats: contacts.map(({ id, name, kind, tint }) => ({ id, name, isRoom: kind === 'room', tint: hexOf(agentTint(id, tint)) })),
    often: mostMessagedFirst(contacts, savedRanking(gateway.id)).map(({ id }) => id)
  }
}

/** The page's own colour behind a picture, light and dark (`--pane` in styles.css). */
const panes = { light: '#ffffff', dark: '#141414' }

/** What the pictures are drawn from: the same means there's nothing to draw again. */
export function looksOf(app: AppModel): string {
  const gateway = app.active
  // A picture is long: its length and its end are enough to tell a new one.
  return gateway ? JSON.stringify([gateway.id, ...bots(gateway).map(({ id, tint }) => [id, tint, gateway.pictures.url(id)?.length, gateway.pictures.url(id)?.slice(-24)])]) : ''
}

const bots = (gateway: NonNullable<AppModel['active']>) => gateway.orderedContacts.filter(({ kind }) => kind === 'agent')

export async function picturesOf(app: AppModel): Promise<DesktopPictures> {
  const gateway = app.active
  const drawn: DesktopPictures = {}
  for (const bot of gateway ? bots(gateway) : []) {
    const own = gateway!.pictures.url(bot.id)
    const light = await drawBotPicture(bot, own, panes.light)
    const dark = await drawBotPicture(bot, own, panes.dark)
    if (light && dark) drawn[bot.id] = { light, dark }
  }
  return drawn
}
