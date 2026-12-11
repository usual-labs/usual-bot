/**
 * Port of `Contact.accent` (UsualUI/Avatar/AgentAvatar.swift) and `RGB.readableUnderWhite`
 * (UsualUI/Theme/Theme.swift): the Bot's colour on the message box's main button, darkened until
 * white reads on it. A Bot's colour is its own data, not a theme token; rooms have none and use ink.
 */
import { agentColors, avatarStyle, cssRGB, parseCSSColor, type RGB } from '@/components/avatar/avatarStyle'

function channel(value: number): number {
  return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
}

/** WCAG contrast of white on `rgb`. */
export function contrastWithWhite(rgb: RGB): number {
  const luminance = 0.2126 * channel(rgb.red) + 0.7152 * channel(rgb.green) + 0.0722 * channel(rgb.blue)
  return 1.05 / (luminance + 0.05)
}

export function readableUnderWhite(rgb: RGB): RGB {
  let color = rgb
  while (contrastWithWhite(color) < 4.5) color = { red: color.red * 0.96, green: color.green * 0.96, blue: color.blue * 0.96 }
  return color
}

const fromHex = (value: number): RGB => ({ red: ((value >> 16) & 0xff) / 255, green: ((value >> 8) & 0xff) / 255, blue: (value & 0xff) / 255 })

/** The CSS colour of a Bot's Send and Call buttons. */
export function botAccent(id: string, tint?: string): string {
  const rgb = (tint ? parseCSSColor(tint) : null) ?? fromHex(agentColors[avatarStyle(id).paletteIndex])
  return cssRGB(readableUnderWhite(rgb))
}
