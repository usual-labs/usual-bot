/**
 * Each Bot's colour in a room, its avatar's own, so a name matches the face beside it on messages, quotes
 * and the member list. Bots' colours can be anything, yellow included, so it's darkened as far as the light
 * pane needs to read it and lightened as far as a dark card does. A Bot's colour is its own data, not a
 * theme token: the two shades go in as CSS variables, and `memberColorClass` picks one for the appearance.
 */
import type { CSSProperties } from 'react'
import { agentColors, avatarStyle, cssRGB, parseCSSColor, type RGB } from '@/components/avatar/avatarStyle'
import { readableUnderWhite } from '@/features/composer/accent'

export interface MemberColor {
  light: string
  dark: string
}

const channel = (value: number) => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
const luminance = (rgb: RGB) => 0.2126 * channel(rgb.red) + 0.7152 * channel(rgb.green) + 0.0722 * channel(rgb.blue)
/** `--surface` in the dark, the card the member list is on: what reads there reads on the darker pane too. */
const darkCard = luminance({ red: 0x1f / 255, green: 0x1f / 255, blue: 0x1f / 255 })

/** The contrast of `rgb` as text on a dark card, from 1 to 21. Text wants at least 4.5. */
export function contrastOnDark(rgb: RGB): number {
  return (luminance(rgb) + 0.05) / (darkCard + 0.05)
}

/** `rgb`, lightened toward white only as far as a dark card needs to read it. */
export function readableOnDark(rgb: RGB): RGB {
  let color = rgb
  while (contrastOnDark(color) < 4.5) color = { red: color.red + (1 - color.red) * 0.06, green: color.green + (1 - color.green) * 0.06, blue: color.blue + (1 - color.blue) * 0.06 }
  return color
}

const fromHex = (value: number): RGB => ({ red: ((value >> 16) & 0xff) / 255, green: ((value >> 8) & 0xff) / 255, blue: (value & 0xff) / 255 })

/** The avatar's colour, the Bot's own else the one its ID picks, readable in either appearance. */
export function memberColor(contact: { id: string; tint?: string }): MemberColor {
  const base = (contact.tint ? parseCSSColor(contact.tint) : null) ?? fromHex(agentColors[avatarStyle(contact.id).paletteIndex])
  return { light: cssRGB(readableUnderWhite(base)), dark: cssRGB(readableOnDark(base)) }
}

/** Text in the member's colour; give the element `memberColorStyle` too. */
export const memberColorClass = 'text-[var(--member-light)] dark:text-[var(--member-dark)]'

export function memberColorStyle(color: MemberColor): CSSProperties {
  return { '--member-light': color.light, '--member-dark': color.dark } as CSSProperties
}
