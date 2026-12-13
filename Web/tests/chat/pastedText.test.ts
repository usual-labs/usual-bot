import { describe, expect, it } from 'vitest'
import { byteCount, inlinePastes, isLongPaste, isPasted, pastedAttachment, pasteSummary, shownFileName } from '@/model/chat/pastedText'

describe('a long paste', () => {
  it('is over 3,000 characters or 40 lines', () => {
    expect(isLongPaste('a'.repeat(3000))).toBe(false)
    expect(isLongPaste('a'.repeat(3001))).toBe(true)
    expect(isLongPaste(Array(40).fill('x').join('\n'))).toBe(false)
    expect(isLongPaste(Array(41).fill('x').join('\n'))).toBe(true)
    expect(isLongPaste(Array(41).fill('x').join('\r\n'))).toBe(true)
  })

  it('counts an emoji as one character', () => {
    expect(isLongPaste('😀'.repeat(3000))).toBe(false)
  })

  it('goes as a file named as Hermes’s desktop app names one', async () => {
    const file = pastedAttachment('hello', new Date(2026, 11, 7, 22, 18, 4))
    expect(file.name).toMatch(/^pasted_content_20261207-221804_[0-9a-f]{4}\.txt$/)
    expect(isPasted(file.name)).toBe(true)
    expect(await file.data.text()).toBe('hello')
    expect(isPasted('/home/hermes/attachments/PASTED_CONTENT_x-2.TXT')).toBe(true)
    expect(isPasted('notes.txt')).toBe(false)
    expect(shownFileName(file.name)).toBe('Pasted text')
    expect(shownFileName('notes.txt')).toBe('notes.txt')
  })

  it('goes back in the message after what you wrote', () => {
    expect(inlinePastes('Why?', ['log one', 'log two'])).toBe('Why?\n\nlog one\n\nlog two')
    expect(inlinePastes('  ', ['log'])).toBe('log')
  })

  it('shows its first line with words and its size', () => {
    expect(pasteSummary('\n  first line  \nsecond', 2048)).toEqual({ firstLine: 'first line', size: '3 lines, 2 KB' })
    expect(byteCount(999)).toBe('999 bytes')
    expect(byteCount(1_500_000)).toBe('1.5 MB')
  })
})
