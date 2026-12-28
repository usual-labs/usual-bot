// @vitest-environment jsdom
/** Pictures that came together: their pile in the chat, and the viewer it opens (PicturePile.tsx, PictureViewer.tsx). */
import { act } from 'react'
import { describe, expect, it } from 'vitest'
import { registerDemoFile } from '@/features/files/fileSource'
import { desktopPath, phonePath, tabletPath } from '@/demo/pictures'
import { openPage, type Page } from './openPage'

// jsdom has no canvas to draw the demo's pictures with.
for (const path of [desktopPath, tabletPath, phonePath]) registerDemoFile(path, async () => new Blob(['png'], { type: 'image/png' }))

const pile = () => Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.getAttribute('aria-label') === '3 pictures')
const stage = () => document.querySelector('[data-picture]')?.closest<HTMLElement>('.touch-none') as HTMLElement
const title = () => document.querySelector('[role=dialog] h2')?.textContent

async function openPile(options?: { phone: boolean }): Promise<Page> {
  const page = await openPage('/g/{gateway}/c/forge', options)
  for (let tries = 0; !pile() && tries < 60; tries++) {
    const earlier = Array.from(document.querySelectorAll('button')).find((button) => button.getAttribute('aria-label') === 'Load earlier messages')
    await act(async () => earlier?.click())
    await page.settle(20)
  }
  await act(async () => pile()!.click())
  await page.settle(20)
  return page
}

async function click(target: Element) {
  await act(async () => {
    for (const type of ['pointerdown', 'pointerup']) target.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, button: 0, clientX: 5, clientY: 5 }), { pointerId: 1, pointerType: 'mouse' }))
  })
}

describe('a pile of pictures', () => {
  it('opens on its first, and steps through only its own', async () => {
    const page = await openPile()
    // It fills the window, so it mustn't grow as it opens (dialog.tsx).
    expect(document.querySelector<HTMLElement>('[role=dialog]')!.style.getPropertyValue('--tw-enter-scale')).toBe('1')
    const first = title()
    expect(document.querySelector('[role=dialog] p')?.textContent).toMatch(/^1 of 3 · from Forge/)
    expect(page.has('Previous Picture')).toBe(false)
    await page.press('Next Picture')
    expect(title()).not.toBe(first)
    await page.press('Next Picture')
    expect(page.has('Next Picture')).toBe(false)
  })

  it('zooms with its buttons, and a click beside it closes it only at full size', async () => {
    const page = await openPile()
    expect(page.button('Zoom Out').disabled).toBe(true)
    await page.press('Zoom In')
    expect(page.button('Zoom Out').disabled).toBe(false)
    await click(stage())
    expect(title()).toBeTruthy()
    await page.press('Zoom Out')
    await click(document.querySelector('[data-picture]')!)
    expect(title()).toBeTruthy()
    await click(stage())
    expect(title()).toBeUndefined()
  })

  it('has its actions on a right-click', async () => {
    const page = await openPile()
    await page.settle(60)
    const picture = document.querySelector('img[data-picture]')
    expect(picture).not.toBeNull()
    await page.menu(picture!)
    for (const name of ['Copy', 'Download', 'Show in Chat']) expect(page.has(name)).toBe(true)
  })
})
