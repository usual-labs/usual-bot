/**
 * A Bot's avatar: the picture it was given in the official app, or else its character on a soft
 * circle in its colour. The main Bot, Hermes, wears the app icon in place of a character. A working
 * Bot wears a green dot with a ring growing out of it, one that needs you an amber dot. Sizes are in
 * CSS pixels; the browser's zoom grows them.
 */
import type { CSSProperties } from 'react'
import { agentTint, avatarStyle } from '@/components/avatar/avatarStyle'
import { useApp } from '@/model/react'
import { useModel } from '@/model/observable'
import { type Activity, type Contact, isMainBot } from '@/model/contact'
import { cn } from '@/lib/utils'
import hermesMark from '@artwork/hermes-mark.png'
import './avatar.css'

// The characters are plain PNGs in Web/artwork, which the iPhone app uses too. Only their
// addresses are bundled; each loads when an avatar shows it.
const art: Record<string, string> = Object.fromEntries(
  Object.entries(import.meta.glob<string>('@artwork/Avatars/avatar-*.png', { eager: true, query: '?url', import: 'default' })).flatMap(
    ([path, url]) => {
      const slug = /avatar-([a-z]+)\.png$/.exec(path)?.[1]
      return slug ? [[slug, url]] : []
    }
  )
)

/** The character image for a slug, if it's bundled. */
export function avatarArt(character: string): string | undefined {
  return art[character]
}

/** A Bot's own picture on the gateway in use, as a data URL, or `null` to draw its character. */
export function useBotPicture(contactId: string): string | null {
  const app = useApp()
  const pictures = useModel(app.active?.pictures ?? null)
  return pictures?.url(contactId) ?? null
}

export function AgentAvatar({
  contact,
  size = 44,
  showsStatus = true,
  picture,
  className
}: {
  contact: Pick<Contact, 'id' | 'tint' | 'activity' | 'kind' | 'details'>
  size?: number
  /** Off where a badge has the corner, or the row around it already says the Bot is at work. */
  showsStatus?: boolean
  /** The Bot's own picture; left out, it's read from the gateway in use. */
  picture?: string | null
  className?: string
}) {
  const own = useBotPicture(contact.id)
  const shown = picture === undefined ? own : picture
  const style = avatarStyle(contact.id)
  const tint = agentTint(contact.id, contact.tint)
  const main = isMainBot(contact as Contact)
  return (
    <span className={cn('relative inline-block shrink-0', className)} style={{ width: size, height: size }} aria-hidden="true">
      <span
        className="absolute inset-0 overflow-hidden rounded-full bg-pane"
        style={!shown && !main ? { backgroundColor: `color-mix(in srgb, ${tint} 28%, var(--pane))` } : undefined}
      >
        {shown ? (
          <img src={shown} alt="" draggable={false} className="size-full object-cover" />
        ) : main ? (
          // The icon's framing: the drawing 104% wide on white, 3%
          // right of centre, its bust running 6% off the bottom. The rim keeps the white disc round
          // on a white list in light mode.
          <span className="absolute inset-0 rounded-full border border-border bg-artwork-fill">
            <img
              src={hermesMark}
              alt=""
              draggable={false}
              className="absolute inset-0 size-full"
              style={{ transform: `translate(${0.03 * size}px, ${0.0626 * size}px) scale(1.04)` }}
            />
          </span>
        ) : avatarArt(style.character) ? (
          // The art keeps a transparent margin; fill more of the circle with the character.
          <img src={avatarArt(style.character)} alt="" draggable={false} className="size-full scale-[1.15] object-contain" />
        ) : null}
      </span>
      {showsStatus && <StatusDot activity={contact.activity} avatar={size} />}
    </span>
  )
}

/**
 * Green while a Bot works, amber while it needs you, on its avatar's rim at the bottom right. One
 * dot, as a Bot is only ever one of these.
 */
export function StatusDot({ activity, avatar }: { activity: Activity; avatar: number }) {
  if (activity === 'idle') return null
  const diameter = Math.max(8, Math.round(avatar * 0.27))
  // On the circle's edge, which is this far in from the avatar's corner.
  const inward = avatar * 0.146 - diameter / 2
  const fill = activity === 'working' ? 'bg-online' : 'bg-needs-you-ink'
  const style: CSSProperties = { width: diameter, height: diameter, right: inward, bottom: inward, borderWidth: avatar < 30 ? 1.5 : 2 }
  return (
    <span className="absolute rounded-full border-window" style={style}>
      {activity === 'working' && <span className={cn('working-pulse', fill)} />}
      <span className={cn('absolute inset-0 rounded-full', fill)} />
    </span>
  )
}

/**
 * A room's avatar: two member avatars overlapping on a diagonal, with the room's dot on the front
 * one. The members never show a working ring: none of them is the one at work.
 */
export function RoomAvatar({ members, size = 44, activity = 'idle', pictureOf }: { members: Contact[]; size?: number; activity?: Activity; /** As `AgentAvatar`'s `picture`, for each. */ pictureOf?: (id: string) => string | null }) {
  const memberSize = size * 0.68
  const offset = size - memberSize
  const [first, second] = members
  return (
    <span className="relative inline-block shrink-0" style={{ width: size, height: size }} aria-hidden="true">
      {first && (
        <span className="absolute top-0 left-0 flex">
          <AgentAvatar contact={{ ...first, activity: 'idle' }} size={memberSize} picture={pictureOf?.(first.id)} />
          {!second && <StatusDot activity={activity} avatar={memberSize} />}
        </span>
      )}
      {second && (
        <span className="absolute flex" style={{ left: offset, top: offset }}>
          {/* The gap between the two is the page's own colour: `--avatar-edge` where that isn't the window's. */}
          <span className="absolute -inset-[2px] rounded-full bg-[var(--avatar-edge,var(--window))]" />
          <AgentAvatar contact={{ ...second, activity: 'idle' }} size={memberSize} picture={pictureOf?.(second.id)} />
          <StatusDot activity={activity} avatar={memberSize} />
        </span>
      )}
      {!first && <span className="absolute inset-0 rounded-full bg-bubble" />}
    </span>
  )
}

/** A Bot's or a room's picture; `members` are the room's Bots. */
export function ContactAvatar({
  contact,
  members,
  size,
  showsStatus = true
}: {
  contact: Contact
  members: Contact[]
  size: number
  showsStatus?: boolean
}) {
  return contact.kind === 'room' ? (
    <RoomAvatar members={members} size={size} activity={showsStatus ? contact.activity : 'idle'} />
  ) : (
    <AgentAvatar contact={contact} size={size} showsStatus={showsStatus} />
  )
}
