/**
 * Port of UsualUI/Avatar/AvatarStyle.swift, Theme.agentColors and `RGB(css:)` from Theme.swift.
 *
 * Picks a Bot's character and colour. Both come from the contact ID with a stable hash, so a Bot
 * looks the same on every launch, on every device and in the Mac and iPhone apps.
 */

/** The 50 Usual Bot characters, in catalogue order (`design/avatars`); each is `Avatars/avatar-<slug>.png`. */
export const avatarCharacters = [
  'pip', 'mallow', 'rook', 'tinker', 'orbit', 'moss', 'quill', 'nori', 'pebble', 'zippy',
  'tempo', 'lumen', 'bento', 'fable', 'tally', 'echo', 'patch', 'sprocket', 'puddle', 'seal',
  'bramble', 'dot', 'kite', 'tuck', 'finch', 'miso', 'crumb', 'wisp', 'atlas', 'doodle',
  'glint', 'pogo', 'sift', 'knoll', 'loop', 'peris', 'hush', 'sprig', 'toggle', 'loom',
  'nova', 'drift', 'fizz', 'puck', 'stitch', 'huddle', 'nudge', 'vellum', 'riff', 'mote'
] as const

/**
 * Avatar colours for Bots whose profile doesn't set one. A Bot's colour is its own (the official
 * app lets you pick any), so these are data, not theme tokens.
 */
export const agentColors = [0x6e7bff, 0x1fa971, 0xf2a30f, 0xf0565e, 0x8b5cf6, 0x0ea5e9] as const

/** 32-bit FNV-1a over the UTF-8 bytes. Swift's `hashValue` is randomised per launch, so it can't be used. */
export function fnv1a(text: string): number {
  let hash = 0x811c9dc5
  for (const byte of new TextEncoder().encode(text)) {
    hash ^= byte
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash >>> 0
}

export interface AvatarStyle {
  paletteIndex: number
  character: string
}

export function avatarStyle(seed: string, paletteCount = agentColors.length): AvatarStyle {
  const hash = fnv1a(seed)
  return { paletteIndex: hash % paletteCount, character: avatarCharacters[(hash >>> 8) % avatarCharacters.length] }
}

export interface RGB {
  red: number
  green: number
  blue: number
}

const fromHex = (value: number): RGB => ({ red: ((value >> 16) & 0xff) / 255, green: ((value >> 8) & 0xff) / 255, blue: (value & 0xff) / 255 })

function fromHSL(hue: number, saturation: number, lightness: number): RGB {
  const s = Math.min(Math.max(saturation, 0), 1)
  const l = Math.min(Math.max(lightness, 0), 1)
  const h = (((hue % 360) + 360) % 360) / 360
  const channel = (offset: number) => {
    const k = (offset + h * 12) % 12
    return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))
  }
  return { red: channel(0), green: channel(8), blue: channel(4) }
}

/**
 * The CSS colours Hermes stores for Bots: `#RRGGBB`, or `hsl()` / `hsla()` with spaces or commas.
 * Alpha is ignored; anything else is `null`. Parsed rather than passed to CSS, so a stored value
 * can only ever be a colour.
 */
export function parseCSSColor(css: string): RGB | null {
  const text = css.trim().toLowerCase()
  const hex = /^#?([0-9a-f]{6})$/.exec(text)
  if (hex) return fromHex(Number.parseInt(hex[1], 16))
  if (!text.startsWith('hsl') || !text.endsWith(')')) return null
  const open = text.indexOf('(')
  if (open < 0) return null
  const parts = text
    .slice(open + 1, -1)
    .split(/[\s,/]+/)
    .filter(Boolean)
  if (parts.length < 3 || !parts[1].endsWith('%') || !parts[2].endsWith('%')) return null
  const hue = Number(parts[0].replace('deg', ''))
  const saturation = Number(parts[1].slice(0, -1))
  const lightness = Number(parts[2].slice(0, -1))
  if (![hue, saturation, lightness].every(Number.isFinite)) return null
  return fromHSL(hue, saturation / 100, lightness / 100)
}

export function cssRGB(rgb: RGB): string {
  const to255 = (value: number) => Math.round(Math.min(Math.max(value, 0), 1) * 255)
  return `rgb(${to255(rgb.red)} ${to255(rgb.green)} ${to255(rgb.blue)})`
}

/** A Bot's colour: the one set in the official app, else one picked from its ID. */
export function agentTint(id: string, tint?: string): string {
  const parsed = tint ? parseCSSColor(tint) : null
  return cssRGB(parsed ?? fromHex(agentColors[avatarStyle(id).paletteIndex]))
}
