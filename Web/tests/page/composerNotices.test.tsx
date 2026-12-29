// @vitest-environment jsdom
/** What sits by the message box: the limit notice's Switch Model, a reply to selected words, and what a paste left out. */
import { describe, expect, it } from 'vitest'
import { openPage, type Page } from './openPage'
import { act } from 'react'

function setValue(field: HTMLTextAreaElement, words: string) {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, words)
  field.dispatchEvent(new Event('input', { bubbles: true }))
}

/** Selects the first of `words` in Tutor's chat. */
async function select(page: Page, words: string) {
  // The demo loads this chat's long history after its last messages, and draws them all again: words
  // selected before that are gone.
  const thread = page.app.active!.thread('tutor')
  for (let tries = 0; tries < 200 && thread.transcriptLoad === 0; tries++) await page.settle(25)
  // Messages are drawn a moment after the chat opens.
  for (let tries = 0; tries < 40 && !document.querySelector('main')?.textContent?.includes(words); tries++) await page.settle(25)
  const chat = document.querySelector('main')!
  // jsdom lays nothing out: the chat is a window's size, and the words are inside it.
  chat.getBoundingClientRect = () => new DOMRect(0, 0, 900, 700)
  const walker = document.createTreeWalker(chat, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const at = node.textContent!.indexOf(words)
    if (at < 0 || !node.parentElement?.closest('[data-item-id]')) continue
    const range = document.createRange()
    range.setStart(node, at)
    range.setEnd(node, at + words.length)
    await act(async () => {
      // As a press on the words does.
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
      window.getSelection()!.removeAllRanges()
      window.getSelection()!.addRange(range)
      document.dispatchEvent(new Event('selectionchange'))
      await new Promise((resolve) => setTimeout(resolve, 40))
    })
    return
  }
  throw new Error(`“${words}” isn’t in the chat: ${document.querySelector('main')?.textContent?.slice(-1500)}`)
}

describe('the limit notice', () => {
  it('opens the chat’s model list from Switch Model', async () => {
    const page = await openPage('/g/{gateway}/c/tutor')
    for (let tries = 0; tries < 40 && !page.has('Switch Model'); tries++) await page.settle(50)
    expect(page.text()).toMatch(/You’ve used 91% of .+ weekly limit\. It resets/)
    await page.press('Switch Model')
    await page.settle(50)
    expect(document.querySelector('[aria-label="Search models"]')).not.toBeNull()
    await page.press('Hide this warning')
    expect(page.text()).not.toMatch(/You’ve used 91%/)
  })
})

describe('Reply on selected words', () => {
  it('opens a field at them, and quotes them with what you say', async () => {
    const page = await openPage('/g/{gateway}/c/tutor')
    const words = 'with the stress on'
    await select(page, words)
    expect(document.querySelector('[data-slot=reply-to-words]')).not.toBeNull()
    await act(async () => document.querySelector<HTMLButtonElement>('[data-slot=reply-to-words]')!.click())
    const field = document.querySelector<HTMLTextAreaElement>('[aria-label="Your reply to this quote"]')!
    expect(document.querySelector('[data-slot=reply-to-words]')).toBeNull()
    await act(async () => setValue(field, 'Say more about this'))
    await page.key(field, 'Enter')
    expect(page.app.active!.drafts.quotes('tutor')).toMatchObject([{ lines: [words], note: 'Say more about this' }])
    expect(document.querySelector('[aria-label="Your reply to this quote"]')).toBeNull()
  })

  it('quotes nothing when the field is closed', async () => {
    const page = await openPage('/g/{gateway}/c/tutor')
    await select(page, 'with the stress on')
    await act(async () => document.querySelector<HTMLButtonElement>('[data-slot=reply-to-words]')!.click())
    await page.key(document.querySelector('[aria-label="Your reply to this quote"]')!, 'Escape')
    expect(page.app.active!.drafts.quotes('tutor')).toEqual([])
    expect(document.querySelector('[aria-label="Your reply to this quote"]')).toBeNull()
  })
})

describe('a paste', () => {
  it('says under the box what it left out, until its ✕', async () => {
    const page = await openPage('/g/{gateway}/c/tutor')
    const gone = new File(['x'], 'Screenshot.png', { type: 'image/png' })
    gone.arrayBuffer = () => Promise.reject(new DOMException('gone', 'NotFoundError'))
    const paste = new Event('paste', { bubbles: true, cancelable: true })
    Object.assign(paste, { clipboardData: { files: [gone], types: ['Files'], getData: () => '' } })
    await act(async () => {
      page.box().dispatchEvent(paste)
    })
    for (let tries = 0; tries < 40 && !page.has('Dismiss'); tries++) await page.settle(25)
    expect(page.text()).toContain('“Screenshot.png” couldn’t be read, so it isn’t attached.')
    await page.press('Dismiss')
    expect(document.querySelector('main')?.textContent).not.toContain('Screenshot.png')
  })
})
