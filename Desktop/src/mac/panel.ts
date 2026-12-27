import { BrowserWindow, screen } from 'electron'
import type { DesktopWindowKind } from '../../../Web/shared/desktopTrials.js'
import { watchWindow } from '../watch/watchApp.js'
import type { Windows } from '../windows.js'

/**
 * A window that floats over every app and Space, full-screen ones included, without bringing the
 * app forward: Electron's `panel` type is a non-activating NSPanel, so the app you're in stays in
 * front while the panel has the keyboard. The page draws its own card on a clear window.
 */
export function makePanel(windows: Windows, options: { origin: string; preload: string }, kind: DesktopWindowKind, size: { width: number; height: number }, takesKeyboard: boolean): BrowserWindow {
  const window = new BrowserWindow({
    ...size,
    type: 'panel',
    show: false,
    frame: false,
    transparent: true,
    hasShadow: false,
    resizable: false,
    movable: takesKeyboard,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    focusable: takesKeyboard,
    hiddenInMissionControl: true,
    alwaysOnTop: true,
    webPreferences: {
      preload: options.preload,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: true,
      additionalArguments: [`--usual-window=${kind}`]
    }
  })
  watchWindow(window, kind)
  windows.guard(window)
  windows.addPanel(window, kind)
  window.setAlwaysOnTop(true, takesKeyboard ? 'floating' : 'status')
  // Without `skipTransformProcessType` the app would leave the Dock while the panel is made.
  window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true })
  if (!takesKeyboard) window.setIgnoreMouseEvents(true)
  void window.loadURL(`${options.origin}/?window=${kind}`)
  return window
}

/** The screen with the pointer, as the Mac app's panel and pill choose it. */
export const pointerArea = () => screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea
