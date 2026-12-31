// @vitest-environment jsdom
/** Reply to selection (⌃⌘L): words picked in a message become a quote (src/features/composer/selectionReply.ts). */
import { beforeEach, describe, expect, it } from 'vitest'
import { selectionQuote } from '@/features/composer/selectionReply'

beforeEach(() => {
  document.body.innerHTML = `
    <nav><p id="sidebar">Forge</p></nav>
    <div data-chat="room">
      <div role="log">
        <article data-quote-author="Forge" data-quote-mention="forge">
          <span id="name">Forge</span>
          <div class="message-markdown"><p id="reply">Disk is 91% full</p></div>
          <span id="sent">14:02</span>
        </article>
        <article data-quote-author="You"><span id="mine" data-find-text="">Clean it up</span></article>
        <div data-slot="status-row"><span id="status">3m</span></div>
        <p id="notice">Model changed</p>
        <div role="article"><span id="queued" data-find-text="">Not sent yet</span></div>
      </div>
      <textarea id="field">typed</textarea>
    </div>
    <div data-chat="side"><article data-quote-author="Scout"><p id="beside" data-find-text="">Beside it</p></article></div>`
})

const quote = (id: string, chat = 'room', text = document.getElementById(id)!.textContent!) => selectionQuote({ text, anchor: document.getElementById(id) }, chat)

describe('selectionQuote', () => {
  it('quotes the message’s author, and in a room addresses them', () => {
    expect(quote('reply', 'room', 'Disk is 91%')).toEqual({ author: 'Forge', excerpt: 'Disk is 91%', mention: 'forge', lines: ['Disk is 91%'], note: '' })
    expect(quote('mine')).toMatchObject({ author: 'You', mention: null })
  })

  it.each(['status', 'notice', 'name', 'sent', 'queued', 'sidebar', 'field'])('has no reply to what isn’t a message’s words: %s', (id) => {
    expect(quote(id)).toBeNull()
  })

  it('leaves the words of the chat beside it to that chat', () => {
    expect(quote('beside')).toBeNull()
    expect(quote('beside', 'side')?.author).toBe('Scout')
  })

  it('needs words', () => {
    expect(quote('reply', 'room', '   ')).toBeNull()
    expect(selectionQuote(null, 'room')).toBeNull()
  })
})
