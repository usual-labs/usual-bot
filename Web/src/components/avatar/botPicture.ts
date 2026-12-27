/**
 * Port of UsualUI/Avatar/AvatarSnapshot.swift: a Bot's avatar drawn to a PNG, for its notifications
 * (model/notifications/pictures.ts). `AgentAvatar` is the same on the page.
 */
import { avatarArt } from '@/components/avatar/AgentAvatar'
import { agentTint, avatarStyle } from '@/components/avatar/avatarStyle'
import { type Contact, isMainBot } from '@/model/contact'
import hermesMark from '@artwork/hermes-mark.png'

const size = 128
const kept = new Map<string, Promise<string | null>>()

/** What the drawing takes from the page: it changes with light and dark. */
export function pictureLook(): string {
  return typeof document === 'undefined' ? '' : getComputedStyle(document.documentElement).getPropertyValue('--pane').trim()
}

export function drawBotPicture(bot: Contact, own: string | null, pane = pictureLook()): Promise<string | null> {
  const key = [bot.id, bot.tint, pane, own ?? ''].join('\n')
  const known = kept.get(key)
  if (known) return known
  // Pictures are large keys: a Bot's old looks go with its new one, but for light's and dark's.
  const olds = [...kept.keys()].filter((old) => old.startsWith(`${bot.id}\n`))
  for (const old of olds.slice(0, -1)) kept.delete(old)
  const drawing = draw(bot, own, pane).catch(() => null)
  kept.set(key, drawing)
  return drawing
}

async function draw(bot: Contact, own: string | null, pane: string): Promise<string | null> {
  const main = isMainBot(bot)
  const source = own ?? (main ? hermesMark : avatarArt(avatarStyle(bot.id).character))
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const context = canvas.getContext('2d')
  if (!context || !source) return null
  const image = new Image()
  image.src = source
  await image.decode()
  context.beginPath()
  context.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2)
  context.clip()
  context.fillStyle = main ? '#fff' : pane || '#fff'
  context.fillRect(0, 0, size, size)
  if (!own && !main) {
    context.globalAlpha = 0.28
    context.fillStyle = agentTint(bot.id, bot.tint)
    context.fillRect(0, 0, size, size)
    context.globalAlpha = 1
  }
  // `AgentAvatar`'s framing: a picture fills the circle, the character 115% of it, and Hermes's mark sits 3% right and 6% low.
  const { naturalWidth: width, naturalHeight: height } = image
  const scale = own ? Math.max(size / width, size / height) : (main ? 1.04 : 1.15) * Math.min(size / width, size / height)
  const [right, down] = !own && main ? [0.03 * size, 0.0626 * size] : [0, 0]
  context.drawImage(image, (size - width * scale) / 2 + right, (size - height * scale) / 2 + down, width * scale, height * scale)
  return canvas.toDataURL('image/png')
}
