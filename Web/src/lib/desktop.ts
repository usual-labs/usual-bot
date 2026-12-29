/**
 * The Mac app around this page (`Desktop/`): its preload script gives the page this bridge. Without one the
 * page is open in a browser, for developing and for its own tests: everything the Mac does is left out
 * there, and the words stay the Mac's.
 */
import type { DesktopBridge, DesktopTitleBar } from '@shared/desktop'
import type { DesktopMac } from '@shared/desktopMac'

export const desktop: DesktopBridge | null =
  typeof window === 'undefined' ? null : ((window as { usualBotDesktop?: DesktopBridge }).usualBotDesktop ?? null)

/** The rest of the bridge (`shared/desktopMac.ts`): the log, the ⌥Space panel, push to talk and more. */
export const desktopMac: DesktopMac | null = desktop?.mac ?? null

/** A window of the app's with a page of its own (features/desk/DesktopWindow.tsx) instead of the chats. */
export const isDesktopExtraWindow = desktopMac !== null && ['quick', 'talk'].includes(desktopMac.window)

/** The device that dials the gateway, as a sentence calls it. The phone has its own (`Mobile/src/phone/device.ts`). */
export const thisDevice: string = 'this Mac'

/** Which app a link was opened in (`shared/usualLinks.ts`). */
export const linkSource: 'mac' | 'iphone' = 'mac'

/** The traffic lights' room at 100% (Desktop/src/titleBar.ts), until the app says otherwise. */
let titleBar: DesktopTitleBar = { left: 90, top: 38 }
const titleBarListeners = new Set<() => void>()

desktop?.onTitleBar((room) => {
  titleBar = room
  document.documentElement.style.setProperty('--desktop-lights-top', `${room.top}px`)
  document.documentElement.style.setProperty('--desktop-lights-left', `${room.left}px`)
  for (const listener of titleBarListeners) listener()
})

export const desktopTitleBar = {
  get: (): DesktopTitleBar | null => (desktop ? titleBar : null),
  subscribe(listener: () => void): () => void {
    titleBarListeners.add(listener)
    return () => titleBarListeners.delete(listener)
  }
}

let isAt = desktopMac?.atMac?.atStart ?? null
desktopMac?.atMac?.onChange((now) => {
  isAt = now
})

/** Whether you're at this Mac, in any app. `null` when it can't be told: a browser, or an app from before it. */
export const isAtMac = (): boolean | null => isAt

/** Where a link out of Usual Bot opens: the default browser (Desktop/src/policy.ts). */
export const newTab = 'in your browser'

/** The page can't reach the app's own server, and the app quits when that stops. */
export const serverGone = 'Usual Bot’s own server stopped. Quit Usual Bot and open it again.'
