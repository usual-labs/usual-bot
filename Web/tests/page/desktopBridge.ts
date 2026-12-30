/** The Mac app's side of `window.usualBotDesktop`, for a page's test. Import it before anything of the page's: the page reads the bridge as it loads. */
import type { DesktopDiagnostics, HermesHere } from '@shared/desktop'
import type { DesktopChoices, DesktopLock, DesktopQuickKey, DesktopQuickKeyChange, DesktopTalkKey, DesktopTalkStatus, DesktopWindowKind } from '@shared/desktopMac'
import { act } from 'react'

type Handler = (value: never) => void

const handlers = new Map<string, Set<Handler>>()
const listen = (name: string) => (handler: Handler) => {
  const heard = handlers.get(name) ?? handlers.set(name, new Set()).get(name)!
  heard.add(handler)
  return () => void heard.delete(handler)
}

/** What the page asked for, and what the app answers. */
export const desk = {
  did: [] as Array<[string, unknown?]>,
  lock: { isOn: false, delay: 0, isLocked: false, isAsking: false, method: 'touchID', canAsk: true } as DesktopLock,
  quickKey: { label: '⌥Space', isOn: true, problem: null } as DesktopQuickKey,
  talk: { key: null as DesktopTalkKey | null, status: 'off' as DesktopTalkStatus },
  diagnostics: { records: true, bytes: 3_400_000, oldest: Date.now() - 86_400_000 * 1.5, keepsCrashes: true, crashes: [], offer: null } as DesktopDiagnostics,
  snapshot: null as Uint8Array | null,
  hermesApp: false,
  hermesHere: null as HermesHere | null,
  extras: { packaged: true, opensAtLogin: false, loginNeedsApproval: false, extensions: [], shared: true },
  choices: { spellCheck: true, menuBar: true, autoUpdate: true, betas: false } as DesktopChoices,
  listen,
  async fire(name: string, value?: unknown) {
    await act(async () => handlers.get(name)?.forEach((handler) => handler(value as never)))
  }
}

const did =
  (name: string) =>
  (value?: unknown): void =>
    void desk.did.push([name, value])

const mac = {
  window: 'main' as DesktopWindowKind,
  ...Object.fromEntries(['log', 'panelDrawn', 'closePanel', 'sizePanel', 'open', 'setTalking', 'setGlance', 'installUpdate', 'showLoginItems', 'showChromiumLicences'].map((name) => [name, did(name)])),
  ...Object.fromEntries(['onPanel', 'onOpen', 'onTalk', 'onAnswer', 'onIncoming', 'onUpdate'].map((name) => [name, listen(name)])),
  update: async () => ({ state: 'off', why: 'notPackaged' }),
  allow: async (permission: string) => (did('allow')(permission), false),
  quickKey: {
    read: async () => desk.quickKey,
    change: async (change: DesktopQuickKeyChange) => {
      did('quickKey')(change)
      if (change.to === 'combo') desk.quickKey = { label: change.label, isOn: true, problem: null }
      if (change.to === 'off') desk.quickKey = { label: null, isOn: false, problem: null }
      if (change.to === 'default') desk.quickKey = { label: '⌥Space', isOn: true, problem: null }
      return desk.quickKey
    }
  },
  talkKey: async () => desk.talk,
  chooseTalkKey: async (key: DesktopTalkKey | null) => {
    desk.talk = { key, status: key ? 'needsPermission' : 'off' }
    return desk.talk.status
  },
  extras: async () => desk.extras,
  setOpensAtLogin: async (on: boolean) => (desk.extras = { ...desk.extras, opensAtLogin: on }),
  choices: async () => desk.choices,
  choose: async (change: Partial<DesktopChoices>) => (did('choose')(change), (desk.choices = { ...desk.choices, ...change })),
  setBusy: did('busy'),
  lock: {
    get atStart() {
      return desk.lock
    },
    onChange: listen('lock'),
    change: async (change: unknown) => (did('lock')(change), desk.lock),
    unlock: async () => (did('unlock')(), true)
  }
}

/** Which of the app's windows the page is in. */
export const inWindow = (kind: DesktopWindowKind) => void (mac.window = kind)

Object.assign(window, {
  usualBotDesktop: {
    version: 1,
    ...Object.fromEntries(['setMenu', 'setBadge', 'setAppearance', 'notify', 'closeNotification', 'relaunch'].map((name) => [name, did(name)])),
    ...Object.fromEntries(['onCommand', 'onNotificationClick', 'onTitleBar', 'onKeychainWaiting'].map((name) => [name, listen(name)])),
    shownNotifications: async () => [],
    keychainWaiting: async () => false,
    hermesApp: { isInstalled: async () => desk.hermesApp, openSettings: did('hermesSettings') },
    hermesHere: async () => desk.hermesHere,
    files: { share: did('share'), openInPreview: did('preview'), open: did('open'), quickLook: did('quickLook'), shareLink: did('shareLink'), shareAll: did('shareAll') },
    diagnostics: {
      read: async () => desk.diagnostics,
      change: async (change: Partial<DesktopDiagnostics>) => (desk.diagnostics = { ...desk.diagnostics, ...change }),
      export: async () => (did('export')(), false),
      deleteAll: async () => (did('deleteAll')(), (desk.diagnostics = { ...desk.diagnostics, bytes: 0, oldest: null, crashes: [], offer: null })),
      shareCrash: did('shareCrash'),
      offered: () => {
        did('offered')()
        desk.diagnostics = { ...desk.diagnostics, offer: null }
        void desk.fire('diagnostics', desk.diagnostics)
      },
      onChange: listen('diagnostics')
    },
    snapshot: async () => desk.snapshot,
    about: async () => ({ version: '1.2.3', electron: '45.7.0', system: 'macOS 27.3', device: 'Mac15,6' }),
    zoom: { steps: [0.9, 1, 1.1], read: async () => 1, choose: did('zoom'), onChange: listen('zoom') },
    mac
  }
})
