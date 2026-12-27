/** Usual Bot Desktop's side of `window.usualBotDesktop`, for a page's test. Import it before anything of the page's: the page reads the bridge as it loads. */
import type { DesktopLock, DesktopQuickKey, DesktopQuickKeyChange, DesktopTalkKey, DesktopTalkStatus } from '@shared/desktopTrials'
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
  extras: { packaged: true, opensAtLogin: false, loginNeedsApproval: false, extensions: [], shared: true },
  async fire(name: string, value?: unknown) {
    await act(async () => handlers.get(name)?.forEach((handler) => handler(value as never)))
  }
}

const did =
  (name: string) =>
  (value?: unknown): void =>
    void desk.did.push([name, value])

const trials = {
  window: 'main',
  ...Object.fromEntries(['log', 'showLog', 'writeRuns', 'setRunning', 'panelDrawn', 'closePanel', 'sizePanel', 'open', 'setTalking', 'setGlance', 'checkForUpdate', 'installUpdate', 'showLoginItems'].map((name) => [name, did(name)])),
  ...Object.fromEntries(['onLines', 'onMark', 'onPanel', 'onOpen', 'onTalk', 'onAnswer', 'onIncoming', 'onUpdate'].map((name) => [name, listen(name)])),
  readRuns: async () => null,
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
  lock: {
    get atStart() {
      return desk.lock
    },
    onChange: listen('lock'),
    change: async (change: unknown) => (did('lock')(change), desk.lock),
    unlock: async () => (did('unlock')(), true)
  }
}

Object.assign(window, {
  usualBotDesktop: {
    version: 1,
    ...Object.fromEntries(['setMenu', 'setBadge', 'setAppearance', 'notify', 'closeNotification', 'relaunch'].map((name) => [name, did(name)])),
    ...Object.fromEntries(['onCommand', 'onNotificationClick', 'onTitleBar', 'onKeychainWaiting'].map((name) => [name, listen(name)])),
    shownNotifications: async () => [],
    keychainWaiting: async () => false,
    zoom: { steps: [0.9, 1, 1.1], read: async () => 1, choose: did('zoom'), onChange: listen('zoom') },
    trials
  }
})
