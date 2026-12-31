/**
 * The whole page over the demo's Bots, in jsdom: what a person would see and press, without a
 * browser. jsdom lays nothing out, so sizes and positions aren't checked here.
 */
import { setPhone } from './browser'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import { afterEach, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { createDemoApp } from '@/demo'
import { currentCall } from '@/features/voice/currentCall'
import { ChatWindow } from '@/features/shell/ChatWindow'
import { Shell } from '@/features/shell/Shell'
import { ownWindowName } from '@/lib/ownWindow'
import { otherPages } from '@/model/gateway/otherPages'
import type { AppModel } from '@/model/AppModel'
import { AppProvider } from '@/model/react'
import '@/model/profile/ProfileFeatures'
import type { AppInfo } from '@shared/api'

// The first draw of a whole page is slow on a busy machine.
vi.setConfig({ testTimeout: 20_000 })

const info = { demo: true, gateways: [], build: { version: '1.0', build: 1 } } as unknown as AppInfo

export interface Page {
  app: AppModel
  /** Every button's name on the page, in order. */
  buttons(): string[]
  button(name: string | RegExp): HTMLButtonElement
  has(name: string | RegExp): boolean
  text(): string
  press(name: string | RegExp): Promise<void>
  /** Right-clicks `target`. */
  menu(target: Element): Promise<void>
  type(words: string): Promise<void>
  box(): HTMLTextAreaElement
  key(target: Element | Window, key: string, more?: KeyboardEventInit): Promise<void>
  settle(ms?: number): Promise<void>
}

const cleanups: Array<() => void> = []
afterEach(() => {
  cleanups.splice(0).forEach((clean) => clean())
  document.body.innerHTML = ''
  window.localStorage.clear()
})

/** The side pane's tabs, the one in view in brackets; none while it's hidden. */
export const tabs = (): string[] => [...document.querySelectorAll('[role=tab]')].map((tab) => (tab.getAttribute('aria-selected') === 'true' ? `[${tab.textContent}]` : tab.textContent))

export const nameOf = (element: Element): string => (element.getAttribute('aria-label') ?? element.textContent ?? '').trim()

/** Opens the page at `path` (`{gateway}` is the demo's gateway in use). */
export async function openPage(path: string, options: { phone?: boolean; flags?: string; own?: boolean } = {}): Promise<Page> {
  setPhone(!!options.phone)
  // `own`: a chat in a window of its own.
  window.name = options.own ? ownWindowName(path) : ''
  otherPages.isOwn = !!options.own
  const app = createDemoApp(info, new URLSearchParams(options.flags ?? ''))
  app.start()
  window.history.replaceState(null, '', path.replace('{gateway}', app.active!.id))
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  await act(async () => {
    root.render(
      <BrowserRouter>
        <TooltipProvider>
          <AppProvider app={app}>
            {options.own ? <ChatWindow app={app} /> : <Shell />}
          </AppProvider>
        </TooltipProvider>
      </BrowserRouter>
    )
  })
  cleanups.push(() => {
    act(() => root.unmount())
    currentCall.end()
    app.stop()
  })
  const matches = (element: Element, name: string | RegExp) => (typeof name === 'string' ? nameOf(element) === name : name.test(nameOf(element)))
  const pressable = () => Array.from(document.querySelectorAll<HTMLButtonElement>('button, [role=menuitem], [role=menuitemcheckbox], [role=radio], a[href], [role=option]'))
  const find = (name: string | RegExp) => pressable().find((element) => matches(element, name))
  const page: Page = {
    app,
    buttons: () => pressable().map(nameOf),
    has: (name) => find(name) !== undefined,
    button(name) {
      const found = find(name)
      if (!found) throw new Error(`No button ${String(name)}. There are: ${page.buttons().join(' | ')}`)
      return found
    },
    text: () => document.body.textContent ?? '',
    async menu(target) {
      await act(async () => {
        target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 5, clientY: 5 }))
      })
      await page.settle()
    },
    async press(name) {
      const element = page.button(name)
      await act(async () => {
        element.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }))
        // Not lifted, it's a long press, which opens a menu 0.7 s later.
        element.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, button: 0 }))
        element.click()
      })
    },
    box: () => document.querySelector<HTMLTextAreaElement>('[data-slot=message-box] textarea')!,
    async type(words) {
      const box = page.box()
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(box, words)
        box.dispatchEvent(new Event('input', { bubbles: true }))
      })
    },
    async key(target, key, more = {}) {
      await act(async () => {
        target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...more }))
      })
    },
    async settle(ms = 0) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, ms))
      })
    }
  }
  return page
}
