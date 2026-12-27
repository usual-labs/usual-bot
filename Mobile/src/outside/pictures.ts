/**
 * A Bot's or a room's picture as the chat list shows it (`kit/Avatar.tsx`), as a file: for what iOS
 * draws itself, such as a notification, a widget and the share sheet.
 */
import { agentTint, parseCSSColor } from '@/components/avatar/avatarStyle'
import { type Contact, isMainBot } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { safeWords, watch } from '@/model/watch/watch'
import { type Face, native } from '../../modules/phone-parts'
import { assetFile, avatarPicture, mainPicture } from '../avatars'
import { colors } from '../theme'

/** Pixels: larger than any of them shows it. */
const side = 132
/** How strongly a Bot's colour lies on what's behind. */
const strength = 0.28

/** Each drawn once for as long as it looks the same. */
const drawn = new Map<string, { look: string; file: Promise<string | null> }>()

export async function drawnPicture(gateway: GatewayModel, contact: Contact, dark = false): Promise<string | null> {
  if (!native?.drawFaces) return null
  const members = contact.kind === 'room' ? contact.memberIds.flatMap((id) => [...gateway.contacts, ...gateway.hiddenBots].find((bot) => bot.id === id) ?? []).slice(0, 2) : [contact]
  if (members.length === 0) return null
  const faces = await Promise.all(members.map((bot) => faceOf(gateway, bot, dark)))
  // One over the other on a diagonal, within the circle iOS crops it to.
  if (contact.kind === 'room') {
    const member = 0.68 * 0.875
    Object.assign(faces[0]!, { side: member, left: 0.0625, top: 0.0625 })
    if (faces[1]) Object.assign(faces[1], { side: member, left: 0.9375 - member, top: 0.9375 - member, gap: 0.03 })
  }
  const name = encodeURIComponent(`${gateway.id}-${contact.id}-${dark ? 'dark' : 'light'}`).replaceAll('%', '_')
  const look = JSON.stringify(faces)
  const known = drawn.get(name)
  if (known?.look === look) return known.file
  const file = native.drawFaces(faces, side, name).catch((error: unknown) => {
    watch('problem.picture_drawn', { words: safeWords(error) })
    return null
  })
  drawn.set(name, { look, file })
  return file
}

async function faceOf(gateway: GatewayModel, bot: Contact, dark: boolean): Promise<Face> {
  const { pane } = colors(dark)
  const own = gateway.pictures.url(bot.id)
  if (own) return { picture: own, ground: pane }
  // As the app icon has it, on white.
  if (isMainBot(bot)) return { picture: await assetFile(mainPicture, 'main'), ground: '#ffffff', zoom: 1.04, right: 0.03, down: 0.0626 }
  return { picture: await assetFile(avatarPicture(bot.id), bot.id), ground: blended(agentTint(bot.id, bot.tint), pane), zoom: 1.15 }
}

/** The colour of `tint`, as `rgb(…)`, laid over `ground`. */
function blended(tint: string, ground: string): string {
  const [over, under] = [tint.match(/\d+/g)!.map(Number), parseCSSColor(ground)!]
  return hex([under.red, under.green, under.blue].map((channel, index) => over[index]! * strength + channel * 255 * (1 - strength)))
}

/** A Bot's colour as `#RRGGBB`. */
export const tintHex = (bot: Contact) => hex(agentTint(bot.id, bot.tint).match(/\d+/g)!.map(Number))

const hex = (channels: number[]) => `#${channels.map((channel) => Math.round(channel).toString(16).padStart(2, '0')).join('')}`
