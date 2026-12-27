// @vitest-environment jsdom
/** Reply to selection (⌃⌘L): words picked in a message become a quote (src/features/composer/selectionReply.ts). */
import { describe, expect, it } from 'vitest'
import { selectionQuote } from '@/features/composer/selectionReply'

function page() {
  document.body.innerHTML = `
    <nav><p id="sidebar">Forge</p></nav>
    <main>
      <div role="log">
        <div data-quote-author="Forge" data-quote-mention="forge"><p id="room">Disk is 91% full</p></div>
        <div><p id="plain">Unmarked words</p></div>
      </div>
      <span id="time">1:24</span>
      <textarea id="field">typed</textarea>
    </main>`
  return (id: string) => document.getElementById(id)
}

describe('selectionQuote', () => {
  it('quotes the row’s author, and in a room addresses them', () => {
    const element = page()
    expect(selectionQuote({ text: 'Disk is 91%', anchor: element('room') }, { fallbackAuthor: null })).toEqual({
      author: 'Forge',
      excerpt: 'Disk is 91%',
      mention: 'forge',
      lines: ['Disk is 91%'],
      note: ''
    })
  })

  it('falls back to the chat’s Bot for a row that doesn’t say, in a chat only', () => {
    const element = page()
    expect(selectionQuote({ text: 'Unmarked', anchor: element('plain') }, { fallbackAuthor: 'Scout' })?.author).toBe('Scout')
    expect(selectionQuote({ text: 'Unmarked', anchor: element('plain') }, { fallbackAuthor: null })).toBeNull()
  })

  it('leaves words outside the conversation, or in a field, alone', () => {
    const element = page()
    expect(selectionQuote({ text: 'Forge', anchor: element('sidebar') }, { fallbackAuthor: 'Scout' })).toBeNull()
    expect(selectionQuote({ text: '1:24', anchor: element('time') }, { fallbackAuthor: 'Scout' })).toBeNull()
    expect(selectionQuote({ text: 'typed', anchor: element('field') }, { fallbackAuthor: 'Scout' })).toBeNull()
    expect(selectionQuote({ text: '   ', anchor: element('room') }, { fallbackAuthor: 'Scout' })).toBeNull()
    expect(selectionQuote(null, { fallbackAuthor: 'Scout' })).toBeNull()
  })
})
