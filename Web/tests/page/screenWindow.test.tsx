// @vitest-environment jsdom
/** A Bot's computer and its browser: tabs of its side pane, and windows of their own (TabWindow.tsx). */
import './browser'
import { inWindow } from './desktopBridge'
import { openPage, tabs } from './openPage'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { ComputerView } from '@/features/screen/ComputerView'
import type { Contact } from '@/model/contact'
import { BrowserView } from '@/features/screen/BrowserView'
import { BotBrowser } from '@/model/screen/botBrowser'
import type { BotScreen } from '@/model/screen/botScreen'
import { fakeHTTP } from '../media/fakes'
import { socketFactory } from '../media/fakeSocket'

const drawn = vi.hoisted(() => ({ canvas: null as HTMLElement | null, heard: [] as string[], fails: false }))
vi.mock('@novnc/novnc', () => ({
  default: class {
    viewOnly = true
    constructor(host: HTMLElement) {
      if (drawn.fails) throw new Error('Raw channel missing property: send')
      const canvas = host.appendChild(document.createElement('canvas'))
      canvas.tabIndex = -1
      // As noVNC: every key it hears is its own.
      canvas.addEventListener('keydown', (event) => (drawn.heard.push(event.key), event.preventDefault()))
      drawn.canvas = canvas
    }
    addEventListener() {}
    disconnect() {}
    focus() {
      drawn.canvas!.focus()
    }
  }
}))

const opened: string[] = []
beforeEach(() => {
  opened.length = 0
  drawn.heard.length = 0
  drawn.fails = false
  vi.spyOn(window, 'open').mockImplementation((url) => (opened.push(String(url)), null))
})
afterEach(() => {
  inWindow('main')
  vi.restoreAllMocks()
})

describe('a Bot’s computer', () => {
  it('opens as a tab beside the chat, and moves to a window of its own', async () => {
    const page = await openPage('/g/{gateway}/c/ops/profile')
    await page.settle(50)
    await page.press(/^Ops’s Computer/)
    expect(tabs()).toEqual(['Space', 'Profile', '[Computer]'])
    expect(page.box()).not.toBeNull()
    expect(document.querySelectorAll('[data-slot=bot-screen]')).toHaveLength(1)
    expect(opened).toEqual([])

    await page.menu(document.querySelector('[role=tab][aria-selected=true]')!)
    await page.press('Open in New Window')
    expect(opened).toEqual(['/g/demo-work/c/ops/computer'])
    // Moved, not copied.
    expect(tabs()).toEqual(['Space', '[Profile]'])
    expect(document.querySelector('[data-slot=bot-screen]')).toBeNull()
  })

  it('is all its window has, under its name', async () => {
    for (const [kind, name] of [['computer', 'Ops’s Computer'], ['browser', 'Ops’s Browser']] as const) {
      inWindow(kind)
      const page = await openPage(`/g/{gateway}/c/ops/${kind}`, { own: true })
      // With no main window open here, the count of what waits comes first.
      expect(document.title.endsWith(name)).toBe(true)
      expect(document.querySelector('main h1')?.textContent).toBe(name)
      expect(document.querySelectorAll('[data-slot=bot-screen]')).toHaveLength(1)
      expect([page.has(/^Close/), page.has('Move Back to Pane'), page.box()]).toEqual([false, true, null])
      // The chat isn't being read there.
      expect(page.app.active!.visibleContactId).toBeNull()
      document.body.innerHTML = ''
    }
  })
})

describe('the computer’s picture', () => {
  const contact = { id: 'ops', name: 'Ops', kind: 'agent' } as unknown as Contact
  const screenOf = (more: object) =>
    ({ status: { supported: true, installed: true, running: true }, hasScreen: true, connection: { kind: 'live' }, control: 'you', lease: null, socket: {}, refresh: async () => undefined, disconnect: () => undefined, ...more }) as unknown as BotScreen
  const show = async (screen: BotScreen) => {
    const root = createRoot(document.body.appendChild(document.createElement('div')))
    await act(async () => root.render(<TooltipProvider><ComputerView contact={contact} screen={screen} thread={null} isOnline /></TooltipProvider>))
    return () => act(async () => root.unmount())
  }

  it('has the keys once you take over, all but ⌘Q and ⌘W, which the page hears', async () => {
    const close = await show(screenOf({}))
    const here: string[] = []
    const listener = (event: KeyboardEvent) => void here.push(event.key)
    window.addEventListener('keydown', listener)
    expect(document.activeElement).toBe(drawn.canvas)
    const press = (key: string) => {
      const event = new KeyboardEvent('keydown', { key, metaKey: true, bubbles: true, cancelable: true })
      drawn.canvas!.dispatchEvent(event)
      return event.defaultPrevented
    }
    expect([press('c'), press('w'), press('q')]).toEqual([true, false, false])
    expect(drawn.heard).toEqual(['c'])
    expect(here).toEqual(['c', 'w', 'q'])
    window.removeEventListener('keydown', listener)
    await close()
  })

  it('says so when it can’t start, and the window stays', async () => {
    drawn.fails = true
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const streamRefused = vi.fn()
    const close = await show(screenOf({ streamRefused }))
    expect(streamRefused).toHaveBeenCalled()
    expect(document.body.textContent).toContain('Hand Back')
    await close()
  })
})

it('a Bot’s browser asks where the gateway has it before it connects', async () => {
  const http = fakeHTTP({ 'GET /api/plugins/usual-browser/status?bot=ops': () => ({ available: true }) })
  const sockets = socketFactory()
  const browser = new BotBrowser('ops', { gatewayId: 'gw', http: () => http, makeSocket: sockets })
  const root = createRoot(document.body.appendChild(document.createElement('div')))
  await act(async () => root.render(<TooltipProvider><BrowserView contact={{ id: 'ops', name: 'Ops', kind: 'agent' } as unknown as Contact} browser={browser} thread={null} isOnline /></TooltipProvider>))
  expect(sockets.sockets.map((socket) => socket.query.get('path'))).toEqual(['/api/plugins/usual-browser/feed'])
  await act(async () => root.unmount())
  expect(browser.connection.kind).toBe('idle')
})
