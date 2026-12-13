/**
 * The page's one way to the app (`window.usualBotDesktop`), typed by Web/shared/desktop.ts. The
 * window runs sandboxed with context isolation: the page gets these functions and nothing of
 * Electron or Node.
 */
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { DesktopBridge } from '../../Web/shared/desktop.js'

function listen<T>(channel: string, handler: (value: T) => void): () => void {
  const listener = (_event: IpcRendererEvent, value: T) => handler(value)
  ipcRenderer.on(channel, listener)
  return () => {
    ipcRenderer.removeListener(channel, listener)
  }
}

const bridge: DesktopBridge = {
  version: 1,
  onCommand: (handler) => listen('desktop:command', handler),
  setBadge: (count) => ipcRenderer.send('desktop:badge', count),
  setAppearance: (choice) => ipcRenderer.send('desktop:appearance', choice),
  notify: (notification) => ipcRenderer.send('desktop:notify', notification),
  shownNotifications: () => ipcRenderer.invoke('desktop:shown-notifications'),
  closeNotification: (tag) => ipcRenderer.send('desktop:close-notification', tag),
  onNotificationClick: (handler) => listen('desktop:notification-click', handler),
  onTitleBar: (handler) => listen('desktop:title-bar', handler),
  keychainWaiting: () => ipcRenderer.invoke('desktop:keychain-waiting'),
  onKeychainWaiting: (handler) => listen('desktop:keychain-waiting', handler),
  relaunch: () => ipcRenderer.send('desktop:relaunch')
}

contextBridge.exposeInMainWorld('usualBotDesktop', bridge)
