// @vitest-environment jsdom
/**
 * What the Mac adds to +, and the voice note behind the mic, with the Mac's bridge stood in for.
 */
import { act } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DesktopPhotos, DesktopView } from '@shared/desktopMac'
import { openPage, type Page } from './openPage'

const mac = vi.hoisted(() => ({
  views: vi.fn<() => Promise<DesktopView[] | null>>(async () => null),
  pictureOf: vi.fn(),
  grab: vi.fn(),
  allow: vi.fn(async () => false),
  photos: vi.fn<(coming: (count: number) => void) => Promise<DesktopPhotos>>()
}))
vi.mock('@/lib/desktop', async (original) => {
  const still: Record<string, unknown> = { window: 'main', update: async () => ({ state: 'none' }), ...mac }
  const optional = ['lock', 'atMac', 'quickKey']
  // The rest of the bridge, which answers nothing here.
  const bridge = new Proxy(still, { get: (known, key: string) => known[key] ?? (optional.includes(key) ? undefined : key.startsWith('on') ? () => () => undefined : async () => null) })
  return { ...(await original<object>()), desktopMac: bridge }
})

const opened = async () => {
  const page = await openPage('/g/{gateway}/c/scribe')
  const plus = page.button('Attach')
  await act(async () => void plus.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))
  await page.settle()
  return page
}
const items = () => [...document.querySelectorAll('[role=menuitem]')].map((item) => item.textContent)
const files = () => [...document.querySelectorAll('[aria-label="Files to send"] button')].map((button) => button.getAttribute('aria-label')).filter((name) => name?.startsWith('Remove'))
const micMenu = async (page: Page) => page.menu(document.querySelector('[data-slot=message-box] button[aria-label^=Dictate]')!)

beforeEach(() => {
  vi.clearAllMocks()
  mac.views.mockResolvedValue(null)
  URL.createObjectURL ??= () => 'blob:x'
  URL.revokeObjectURL ??= () => undefined
})

describe('+ on the Mac', () => {
  it('has files, photos and the screen, and nothing about voice', async () => {
    await opened()
    expect(items()).toEqual(['Choose Files', 'Choose Photos', 'Picture of an Area'])
  })

  it('lists the windows once macOS lets it', async () => {
    mac.views.mockResolvedValue([{ id: 'window:4:0', name: 'Ferry times', kind: 'window', icon: null }])
    await opened()
    expect(items()).toContain('Picture of a Window')
  })

  it('puts picked photos in the box, and says which didn’t come', async () => {
    mac.photos.mockResolvedValue({ kind: 'picked', files: [{ name: 'IMG_1.jpeg', data: new Uint8Array([1]) }, { name: 'Long.mov', data: null }], failed: 0 })
    const page = await opened()
    await page.press('Choose Photos')
    await page.settle(50)
    expect(files()).toEqual(['Remove IMG_1.jpeg'])
    expect(page.text()).toContain('“Long.mov” is over the 50 MB limit')
  })

  it('says it’s waiting for photos, and Send waits too', async () => {
    let done: (photos: DesktopPhotos) => void = () => undefined
    mac.photos.mockImplementation((coming) => {
      coming(2)
      return new Promise((resolve) => (done = resolve))
    })
    const page = await opened()
    await page.press('Choose Photos')
    await page.type('Look')
    expect(page.text()).toContain('Getting 2 photos…')
    expect(page.button('Send').getAttribute('aria-disabled')).toBe('true')
    await act(async () => done({ kind: 'cancelled' }))
    expect(page.button('Send').getAttribute('aria-disabled')).toBeNull()
  })

  it('says why macOS will ask before it does', async () => {
    mac.grab.mockResolvedValue({ kind: 'needs', permission: 'screenRecording', asked: false })
    const page = await opened()
    await page.press('Picture of an Area')
    await page.settle()
    expect(page.text()).toContain('macOS will ask to let Usual Bot record the screen.')
    await page.press('Continue')
    await page.settle()
    expect(mac.allow).toHaveBeenCalledWith('screenRecording')
    expect(page.has('Open Settings')).toBe(true)
  })
})

describe('the mic', () => {
  it('has the voice note in its menu', async () => {
    const page = await openPage('/g/{gateway}/c/scribe')
    await micMenu(page)
    expect(items().map((item) => item?.replace(/(⌘|⇧|Ctrl).*/, ''))).toEqual(['Dictate', 'Record Voice Note'])
  })
})
