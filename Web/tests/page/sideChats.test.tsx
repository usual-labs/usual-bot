// @vitest-environment jsdom
/** A side chat in the page (src/features/sideChats): its ways in and out, and two message boxes side by side. */
import './browser'
import { act } from 'react'
import { describe, expect, it } from 'vitest'
import { composerState } from '@/features/composer/composerState'
import type { Attachment } from '@/model/chat/attachment'
import { nameOf, openPage, type Page, tabs } from './openPage'

const pane = () => document.querySelector<HTMLElement>('aside[aria-label="Side Pane"]')!
const main = () => document.querySelector<HTMLElement>('main')!
const box = (inside: HTMLElement) => inside.querySelector<HTMLTextAreaElement>('[data-typing-target]')
const command = (page: Page, key: string) => page.key(document.body, key, { ctrlKey: true })

async function openTutor() {
  const page = await openPage('/g/{gateway}/c/tutor')
  await page.press('Show Side Pane')
  await page.settle(50)
  return page
}

async function startSideChat(page: Page) {
  await command(page, 't')
  await page.settle(50)
  await page.press('Side Chat')
  await page.settle(100)
}

describe('a side chat', () => {
  it('starts from +, empty, and takes the keyboard', async () => {
    const page = await openTutor()
    await startSideChat(page)
    expect(tabs()).toEqual(['Space', '[Side Chat]'])
    expect(pane().textContent).toContain('knows everything your main chat had when this started')
    expect(box(pane())!.getAttribute('placeholder') ?? box(pane())!.getAttribute('aria-placeholder')).toBe('Message Tutor on the side')
    expect(pane().contains(document.activeElement)).toBe(true)
  })

  it('takes a message aside: quoted in its own box, with the main chat’s box as it was', async () => {
    const page = await openTutor()
    const model = page.app.active!
    const waiting = composerState(model.id, 'tutor')
    act(() => waiting.addAttachments([{ id: 'f1', name: 'verbs.pdf', type: 'application/pdf', data: new Blob(['x']) } as unknown as Attachment]))
    const message = [...main().querySelectorAll('[data-item-id], [data-message]')].at(-1) ?? [...main().querySelectorAll('.message-text')].at(-1)!
    await page.menu(message)
    await page.press('Take This Aside')
    await page.settle(100)
    const chat = model.sideChats.of('tutor')[0]
    expect(chat.name).not.toBe('')
    expect(tabs()).toEqual(['Space', `[${chat.name}]`])
    expect([model.drafts.quotes(chat.id).length, model.drafts.quotes('tutor').length]).toEqual([1, 0])
    // The side chat's box isn't another chat you went to.
    expect(waiting.attachments).toHaveLength(1)
  })

  it('gets the page’s keys only while you work in the pane', async () => {
    const page = await openTutor()
    await startSideChat(page)
    const finds = () => [main(), pane()].map((side) => side.querySelector('input[aria-label^="Find"], input[placeholder^="Find"]') !== null)
    await act(async () => box(main())!.focus())
    await page.key(document.body, 'f', { ctrlKey: true })
    await page.settle(50)
    expect(finds()).toEqual([true, false])
    await act(async () => box(pane())!.focus())
    await page.key(document.body, 'f', { ctrlKey: true })
    await page.settle(50)
    expect(finds()).toEqual([true, true])
  })

  it('is in Space once its tab closes, and opens from there', async () => {
    const page = await openTutor()
    await page.press('Side Chats')
    const row = [...pane().querySelectorAll('button')].find((button) => nameOf(button).startsWith('Side chat, A trip to Utrecht'))!
    expect(nameOf(row)).toContain('Added to the main chat')
    await act(async () => row.click())
    await page.settle(100)
    expect(tabs()).toEqual(['Space', '[A trip to Utrecht]'])
    expect(pane().textContent).toContain('een retourtje Utrecht')
    await page.press('Close A trip to Utrecht')
    expect(tabs()).toEqual(['[Space]'])
  })

  it('opens beside its Bot’s chat from its own address, as a notification has it', async () => {
    await openPage('/g/{gateway}/c/side%3Ademo-0000000a')
    await act(async () => new Promise((resolve) => setTimeout(resolve, 100)))
    expect(main().getAttribute('aria-label')).toBe('Tutor')
    expect(tabs()).toEqual(['Space', '[When it’s “de” and when “het”]'])
  })
})
