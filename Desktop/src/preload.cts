/**
 * The page's one way to the app (`window.usualBotDesktop`), typed by Web/shared/desktop.ts. The
 * window runs sandboxed with context isolation: the page gets these functions and nothing of
 * Electron or Node.
 */
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { DesktopBridge } from '../../Web/shared/desktop.js'
import type { DesktopSpeech } from '../../Web/shared/desktopSpeech.js'
import type { DesktopLock, DesktopMac, DesktopWindowKind } from '../../Web/shared/desktopMac.js'

function listen<T>(channel: string, handler: (value: T) => void): () => void {
  const listener = (_event: IpcRendererEvent, value: T) => handler(value)
  ipcRenderer.on(channel, listener)
  return () => {
    ipcRenderer.removeListener(channel, listener)
  }
}

/** The app says which window this is as it makes it (windows.ts): a sandboxed preload can read that before the page runs. */
const kind = (process.argv.find((argument) => argument.startsWith('--usual-window='))?.slice('--usual-window='.length) ?? 'main') as DesktopWindowKind

const mac: DesktopMac = {
  window: kind,
  log: (lines) => ipcRenderer.send('desktop:log', lines),
  onPanel: (handler) => listen('desktop:panel', handler),
  panelDrawn: (room) => ipcRenderer.send('desktop:panel-drawn', room),
  closePanel: () => ipcRenderer.send('desktop:panel-close'),
  sizePanel: (height) => ipcRenderer.send('desktop:panel-size', height),
  grab: (what) => ipcRenderer.invoke('desktop:grab', what),
  views: () => ipcRenderer.invoke('desktop:views'),
  pictureOf: (id) => ipcRenderer.invoke('desktop:picture-of', id),
  photos: (coming) => {
    const stop = listen('desktop:photos-coming', coming)
    return ipcRenderer.invoke('desktop:photos').finally(stop)
  },
  allow: (permission) => ipcRenderer.invoke('desktop:allow', permission),
  open: (path) => ipcRenderer.send('desktop:open', path),
  onOpen: (handler) => listen('desktop:open', handler),
  onLink: (handler) => listen('desktop:link', handler),
  quickKey: {
    read: () => ipcRenderer.invoke('desktop:quick-key'),
    change: (change) => ipcRenderer.invoke('desktop:quick-key-change', change)
  },
  talkKey: () => ipcRenderer.invoke('desktop:talk-state'),
  chooseTalkKey: (key) => ipcRenderer.invoke('desktop:talk-key', key),
  onTalk: (handler) => listen('desktop:talk', handler),
  setTalking: (on) => ipcRenderer.send('desktop:talking', on),
  lock: {
    atStart: ipcRenderer.sendSync('desktop:lock-now') as DesktopLock | null,
    onChange: (handler) => listen('desktop:lock', handler),
    change: (change) => ipcRenderer.invoke('desktop:lock-change', change),
    unlock: () => ipcRenderer.invoke('desktop:unlock')
  },
  atMac: {
    atStart: ipcRenderer.sendSync('desktop:at-mac-now') === true,
    onChange: (handler) => listen('desktop:at-mac', handler)
  },
  setGlance: (glance) => ipcRenderer.send('desktop:glance', glance),
  onAnswer: (handler) => listen('desktop:answer', handler),
  setRoster: (roster) => ipcRenderer.send('desktop:roster', roster),
  setPictures: (pictures) => ipcRenderer.send('desktop:pictures', pictures),
  onAsk: (handler) => listen('desktop:ask', handler),
  answerAsk: (id, answer) => ipcRenderer.send('desktop:asked', { id, answer }),
  onIncoming: (handler) => {
    const stop = listen('desktop:incoming', handler)
    ipcRenderer.send('desktop:incoming-ready')
    return stop
  },
  extras: () => ipcRenderer.invoke('desktop:extras'),
  setOpensAtLogin: (on) => ipcRenderer.invoke('desktop:login', on),
  showLoginItems: () => ipcRenderer.send('desktop:login-items'),
  showChromiumLicences: () => ipcRenderer.send('desktop:chromium-licences'),
  update: () => ipcRenderer.invoke('desktop:update'),
  installUpdate: () => ipcRenderer.send('desktop:update-install'),
  onUpdate: (handler) => listen('desktop:update', handler),
  choices: () => ipcRenderer.invoke('desktop:choices'),
  choose: (change) => ipcRenderer.invoke('desktop:choose', change),
  setBusy: (busy) => ipcRenderer.send('desktop:busy', busy)
}

const speech: DesktopSpeech = {
  lists: () => ipcRenderer.invoke('desktop:speech-lists'),
  permission: () => ipcRenderer.invoke('desktop:speech-permission'),
  ask: () => ipcRenderer.invoke('desktop:speech-ask'),
  hear: (token, options) => ipcRenderer.invoke('desktop:hear', { token, ...options }),
  sound: (token, pcm) => ipcRenderer.send('desktop:sound', { token, pcm }),
  finish: (token) => ipcRenderer.send('desktop:hear-finish', token),
  stop: (token) => ipcRenderer.send('desktop:hear-stop', token),
  onWords: (handler) => listen('desktop:words', handler),
  say: (token, sentence) => ipcRenderer.send('desktop:say', { token, ...sentence }),
  hush: () => ipcRenderer.send('desktop:hush'),
  onSaid: (handler) => listen('desktop:said', handler),
  openSettings: (pane) => ipcRenderer.send('desktop:speech-settings', pane)
}

const bridge: DesktopBridge = {
  version: 1,
  onCommand: (handler) => listen('desktop:command', handler),
  setMenu: (state) => ipcRenderer.send('desktop:menu', state),
  setBadge: (count) => ipcRenderer.send('desktop:badge', count),
  setAppearance: (choice) => ipcRenderer.send('desktop:appearance', choice),
  notify: (notification) => ipcRenderer.send('desktop:notify', notification),
  shownNotifications: () => ipcRenderer.invoke('desktop:shown-notifications'),
  closeNotification: (tag) => ipcRenderer.send('desktop:close-notification', tag),
  onNotificationClick: (handler) => listen('desktop:notification-click', handler),
  onNotificationAnswer: (handler) => listen('desktop:notification-answer', handler),
  onTitleBar: (handler) => listen('desktop:title-bar', handler),
  zoom: {
    // Desktop/src/zoom.ts's: a sandboxed preload can't load another file.
    steps: [0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2],
    read: () => ipcRenderer.invoke('desktop:zoom'),
    choose: (step) => ipcRenderer.send('desktop:zoom-choose', step),
    onChange: (handler) => listen('desktop:zoomed', handler)
  },
  keychainWaiting: () => ipcRenderer.invoke('desktop:keychain-waiting'),
  onKeychainWaiting: (handler) => listen('desktop:keychain-waiting', handler),
  relaunch: () => ipcRenderer.send('desktop:relaunch'),
  hermesApp: {
    isInstalled: () => ipcRenderer.invoke('desktop:hermes-app'),
    openSettings: () => ipcRenderer.send('desktop:hermes-settings')
  },
  hermesHere: () => ipcRenderer.invoke('desktop:hermes-here'),
  macName: () => ipcRenderer.invoke('desktop:mac-name'),
  ...(ipcRenderer.sendSync('desktop:speech-now') === true ? { speech } : {}),
  files: {
    share: (name, data) => ipcRenderer.send('desktop:share-file', { name, data }),
    openInPreview: (name, data) => ipcRenderer.send('desktop:open-in-preview', { name, data }),
    open: (name, data) => ipcRenderer.send('desktop:open-file', { name, data }),
    quickLook: (name, data) => ipcRenderer.send('desktop:quick-look', { name, data }),
    shareLink: (address) => ipcRenderer.send('desktop:share-link', address),
    shareAll: (files) => ipcRenderer.send('desktop:share-files', files)
  },
  diagnostics: {
    read: () => ipcRenderer.invoke('desktop:diagnostics'),
    change: (change) => ipcRenderer.invoke('desktop:diagnostics-change', change),
    export: () => ipcRenderer.invoke('desktop:diagnostics-export'),
    deleteAll: () => ipcRenderer.invoke('desktop:diagnostics-delete'),
    shareCrash: (id) => ipcRenderer.send('desktop:crash-share', id),
    offered: () => ipcRenderer.send('desktop:crash-offered'),
    onChange: (handler) => listen('desktop:diagnostics-changed', handler)
  },
  snapshot: (part) => ipcRenderer.invoke('desktop:snapshot', part),
  about: () => ipcRenderer.invoke('desktop:about'),
  mac
}

contextBridge.exposeInMainWorld('usualBotDesktop', bridge)
