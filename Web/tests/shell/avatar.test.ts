/** Port of UsualUITests/ThemeTests.swift's avatar and colour tests (src/components/avatar/avatarStyle.ts). */
import { describe, expect, it } from 'vitest'
import { agentTint, avatarCharacters, avatarStyle, cssRGB, fnv1a, parseCSSColor } from '@/components/avatar/avatarStyle'

describe('avatarStyle', () => {
  it('hashes as the apps do, so a Bot looks the same everywhere', () => {
    expect(fnv1a('')).toBe(0x811c9dc5)
    expect(fnv1a('a')).toBe(0xe40c292c)
    expect(fnv1a('hermes')).toBe(fnv1a('hermes'))
  })

  it('stays inside the palette and the characters', () => {
    for (const seed of ['hermes', 'atlas', 'forge', '', 'ünïcode', 'room:launch']) {
      const style = avatarStyle(seed)
      expect(style.paletteIndex).toBeGreaterThanOrEqual(0)
      expect(style.paletteIndex).toBeLessThan(6)
      expect(avatarCharacters).toContain(style.character)
    }
    expect(avatarCharacters).toHaveLength(50)
    expect(new Set(avatarCharacters).size).toBe(50)
  })
})

describe('parseCSSColor', () => {
  it('reads hex and the hsl Hermes stores', () => {
    expect(parseCSSColor('#FF8000')).toEqual({ red: 1, green: 0x80 / 255, blue: 0 })
    expect(parseCSSColor('ff8000')).toEqual({ red: 1, green: 0x80 / 255, blue: 0 })
    expect(cssRGB(parseCSSColor('hsl(0 100% 50%)')!)).toBe('rgb(255 0 0)')
    const green = parseCSSColor('hsla(120, 100%, 25%, 0.5)')!
    expect(Math.abs(green.green - 0.5)).toBeLessThan(0.001)
    expect(green.red).toBe(0)
    const cyan = parseCSSColor('hsl(180 68% 58%)')!
    expect(Math.abs(cyan.red - 0.2944)).toBeLessThan(0.001)
    expect(Math.abs(cyan.green - 0.8656)).toBeLessThan(0.001)
    expect(cyan.green).toBe(cyan.blue)
  })

  it('rejects anything else, so a stored value can only be a colour', () => {
    for (const css of ['rebeccapurple', 'hsl(180 68 58)', 'hsl(180 68%)', '', '#FFF', '#GG0000', '#FF000000', 'red; background: url(x)']) {
      expect(parseCSSColor(css)).toBeNull()
    }
  })

  it('uses a Bot’s own colour, else one from its ID', () => {
    expect(agentTint('ops', '#6E7BFF')).toBe('rgb(110 123 255)')
    expect(agentTint('ops', 'nonsense')).toBe(agentTint('ops'))
  })
})
