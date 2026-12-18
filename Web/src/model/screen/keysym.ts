/**
 * Port of HermesKit/Screen/Keysym.swift: an X keysym, the key a VNC key event names. noVNC maps the
 * browser's keys itself; these are for what the page sends on its own, as ⌘ shortcuts sent as
 * Control and the phone's keyboard bar.
 */
export const Keysym = {
  returnKey: 0xff0d,
  tab: 0xff09,
  backspace: 0xff08,
  escape: 0xff1b,
  delete: 0xffff,
  home: 0xff50,
  left: 0xff51,
  up: 0xff52,
  right: 0xff53,
  down: 0xff54,
  pageUp: 0xff55,
  pageDown: 0xff56,
  end: 0xff57,
  shift: 0xffe1,
  control: 0xffe3,
  alt: 0xffe9,
  superKey: 0xffeb,
  /** F1 to F35. */
  function(number: number): number {
    return 0xffbe + Math.min(Math.max(number, 1), 35) - 1
  }
} as const

/**
 * The key that types `character`: Latin-1 as itself, the rest of Unicode as `0x01000000 + code
 * point`, and Return, Tab and Backspace for their control characters. `null` for other control
 * characters.
 */
export function keysymFor(character: string): number | null {
  if (character === '\r\n') return Keysym.returnKey
  const points = [...character]
  if (points.length !== 1) return null
  const value = points[0]!.codePointAt(0)!
  if (value === 0x0a || value === 0x0d) return Keysym.returnKey
  if (value === 0x09) return Keysym.tab
  if (value === 0x08 || value === 0x7f) return Keysym.backspace
  if ((value >= 0x20 && value <= 0x7e) || (value >= 0xa0 && value <= 0xff)) return value
  if (value < 0x20) return null
  return 0x0100_0000 + value
}
