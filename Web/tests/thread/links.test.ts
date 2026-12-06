/** Port of UsualUITests/LinkTests.swift: addresses typed in a message, and which links open (src/features/thread/MessageText.tsx). */
import { describe, expect, it } from 'vitest'
import { linkParts, safeLink } from '@/features/thread/MessageText'

const links = (text: string) => linkParts(text).flatMap((part) => (part.kind === 'link' ? [part.href] : []))

describe('linkParts', () => {
  it('makes typed addresses links', () => {
    expect(links('this was a nice read today: https://seoskill.dev/blog/humanizer-skill')).toEqual(['https://seoskill.dev/blog/humanizer-skill'])
    expect(links('see www.example.com or mail ops@example.com')).toEqual(['https://www.example.com', 'mailto:ops@example.com'])
  })

  it('leaves file names as words', () => {
    expect(links('I left topics.md and README.md alone')).toEqual([])
  })

  it('leaves the full stop or bracket after an address out of it', () => {
    expect(links('Docs at https://hermes.example.com/docs.')).toEqual(['https://hermes.example.com/docs'])
    expect(links('(see https://hermes.example.com/a)')).toEqual(['https://hermes.example.com/a'])
  })

  it('keeps every word', () => {
    const text = 'Mail ops@example.com, then open https://hermes.example.com.'
    expect(linkParts(text).map((part) => part.text).join('')).toBe(text)
  })
})

describe('safeLink', () => {
  it('opens web and mail addresses only', () => {
    expect(safeLink('https://hermes.example.com/guide')).toBe('https://hermes.example.com/guide')
    expect(safeLink('mailto:ops@example.com')).toBe('mailto:ops@example.com')
    expect(safeLink('javascript:alert(1)')).toBeNull()
    expect(safeLink('data:text/html,hi')).toBeNull()
    expect(safeLink('/api/gateways')).toBeNull()
    expect(safeLink(undefined)).toBeNull()
  })
})
