// @vitest-environment jsdom
/** Links to the app itself, in a message and from outside (features/shell/appLinks.ts). */
import { openPage, type Page } from './openPage'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it, vi } from 'vitest'
import { followLink, openOwnLink } from '@/features/shell/appLinks'
import { ShellProvider, type ShellUI } from '@/features/shell/ShellContext'
import { MessageMarkdown, PlainText } from '@/features/thread/MessageText'
import { homeAddress } from '@/demo/home'
import { copiedLink } from '@/model/links/appLink'

const here = () => window.location.pathname + window.location.search
async function open(page: Page, link: string) {
  await act(async () => {
    openOwnLink(link, 'message')
  })
  await page.settle(20)
}

describe('A link to the app', () => {
  it('opens a chat with its text in the message box, once, and sends nothing', async () => {
    const page = await openPage('/g/{gateway}/c/forge')
    const { drafts } = page.app.active!
    const before = page.app.active!.existingThread('atlas')?.state.items.length ?? 0
    drafts.setText('atlas', 'Half a thought')
    await open(page, 'usualbot://chat/atlas?text=Check%20the%20deploy')
    expect(here()).toBe('/g/demo-work/c/atlas')
    expect(drafts.text('atlas')).toBe('Half a thought\n\nCheck the deploy')
    await open(page, 'usualbot://chat/atlas?text=Check%20the%20deploy')
    expect(drafts.text('atlas')).toBe('Half a thought\n\nCheck the deploy')
    expect(page.app.active!.existingThread('atlas')!.state.items.length).toBeGreaterThanOrEqual(before)
    expect(page.app.active!.existingThread('atlas')!.state.items.some((item) => JSON.stringify(item).includes('Check the deploy'))).toBe(false)
  })

  it('opens the lists', async () => {
    const page = await openPage('/g/{gateway}/c/forge')
    await open(page, 'usualbot://waiting')
    expect(document.querySelector('[role=dialog]')?.textContent).toContain('Waiting on you')
    expect(here()).toBe('/g/demo-work/c/forge')
  })

  it('goes to the other gateway for a chat that’s there', async () => {
    const page = await openPage('/g/{gateway}/c/forge')
    await open(page, copiedLink('scout', homeAddress))
    expect(page.app.active!.id).toBe('demo-home')
    expect(here()).toBe('/g/demo-home/c/scout')
  })

  it('stays where you are for a gateway that isn’t added', async () => {
    const page = await openPage('/g/{gateway}/c/forge')
    await open(page, copiedLink('no-such-bot', 'https://elsewhere.example.com'))
    expect(here()).toBe('/g/demo-work/c/forge')
    // The device that copied it reached this gateway at another address.
    await open(page, copiedLink('ops', 'https://elsewhere.example.com'))
    expect(here()).toBe('/g/demo-work/c/ops')
  })

  it('takes this page’s own addresses, and no other site’s', async () => {
    const page = await openPage('/g/{gateway}/c/forge')
    await open(page, `${window.location.origin}/g/demo-work/r/launch`)
    expect(here()).toBe('/g/demo-work/r/launch')
    expect(openOwnLink('https://hermes.example.com/g/demo-work/c/forge', 'message')).toBe(false)
    expect(openOwnLink(`${window.location.origin}/api/info`, 'message')).toBe(false)
  })
})

describe('In a message', () => {
  async function links(content: React.ReactNode) {
    const host = document.body.appendChild(document.createElement('div'))
    const root = createRoot(host)
    await act(async () => root.render(<ShellProvider value={{ isPhone: false } as ShellUI}>{content}</ShellProvider>))
    return Array.from(host.querySelectorAll('a')).map((link) => [link.getAttribute('href'), link.textContent])
  }

  it('they’re links, written out or with words of their own, and code is code', async () => {
    const text = 'See usualbot://chat/forge?row=3, or [the list](usualbot://waiting). Not `usualbot://new` or [this](usualbot://nowhere).'
    expect(await links(<PlainText text={text} />)).toEqual([
      ['usualbot://chat/forge?row=3', 'usualbot://chat/forge?row=3'],
      ['usualbot://waiting', 'usualbot://waiting'],
      ['usualbot://new', 'usualbot://new']
    ])
    expect(await links(<MessageMarkdown text={text} />)).toEqual([
      ['usualbot://chat/forge?row=3', 'usualbot://chat/forge?row=3'],
      ['usualbot://waiting', 'the list']
    ])
  })

  it('open here with a click, and in a tab with a key held for a page’s address', () => {
    const click = (href: string, more: object = {}) => {
      const event = { currentTarget: { href }, metaKey: false, ctrlKey: false, shiftKey: false, preventDefault: vi.fn(), ...more }
      followLink(event as never)
      return event.preventDefault.mock.calls.length > 0
    }
    expect(click('usualbot://waiting', { metaKey: true })).toBe(true)
    expect(click(`${window.location.origin}/g/demo-work/c/forge`)).toBe(true)
    expect(click(`${window.location.origin}/g/demo-work/c/forge`, { metaKey: true })).toBe(false)
    expect(click('https://hermes.example.com/')).toBe(false)
  })
})
