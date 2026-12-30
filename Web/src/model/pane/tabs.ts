/**
 * The tabs of a chat's side pane, and what opening, closing and moving one does to the others. Plain
 * values: `Panes` keeps them for each chat, and an address carries one (`tabKey`) into a window of its own.
 */
import { uuid } from '@/gateway/json'
import { type Contact, profileOf } from '@/model/contact'

export interface FileTab {
  kind: 'file'
  name: string
  /** On the gateway, as the Bot sees it. */
  path: string
  /** Whose files the path names, where that isn't the chat's Bot: a room member's. */
  profile?: string
}

/** A file with no path of its own: one sent with a room's message, by its attachment's ID. */
export interface RoomFileTab {
  kind: 'roomFile'
  name: string
  id: string
}

export type ShownFile = FileTab | RoomFileTab

export type PaneTab =
  /** What the Bot made and shared, or a room's files. Always there, first, and never closed. */
  | { kind: 'space' }
  /** A Bot's profile, open at one of its pages (`''` for its first), or a room's details. */
  | { kind: 'profile'; page: string }
  | { kind: 'browser' }
  | { kind: 'computer' }
  /** The commands the Bot ran in this chat. */
  | { kind: 'commands' }
  /** A shell of yours on the Bot's computer. Any number: `id` tells them apart. */
  | { kind: 'terminal'; id: string }
  /** A side chat, by its ID (`sideChatId`). Any number. */
  | { kind: 'sideChat'; id: string }
  | ShownFile

export type PaneTabKind = PaneTab['kind']

export const spaceTab: PaneTab = { kind: 'space' }

export interface Pane {
  isOpen: boolean
  /** `tabKey` of the tab in view. */
  chosen: string
  /** In order. Space comes before them and isn't among them. */
  tabs: PaneTab[]
}

export const emptyPane: Pane = { isOpen: false, chosen: 'space', tabs: [] }

/** Two tabs with the same key are one tab. It's also how an address names one. */
export function tabKey(tab: PaneTab): string {
  switch (tab.kind) {
    case 'terminal':
      return `terminal:${tab.id}`
    case 'sideChat':
      return `side-chat:${tab.id}`
    case 'file':
      return `file:${tab.profile ?? ''}:${tab.path}`
    case 'roomFile':
      return `room-file:${tab.id}:${tab.name}`
    default:
      return tab.kind
  }
}

const alone: readonly string[] = ['space', 'profile', 'browser', 'computer', 'commands'] satisfies PaneTabKind[]

/** The tab a key names: from an address, so anything else is `null`. */
export function tabOfKey(key: string): PaneTab | null {
  if (key === 'profile') return { kind: 'profile', page: '' }
  if (alone.includes(key)) return { kind: key } as PaneTab
  const colon = key.indexOf(':')
  const [kind, rest] = [key.slice(0, colon), key.slice(colon + 1)]
  if (colon < 0 || rest === '') return null
  if (kind === 'terminal') return { kind, id: rest }
  if (kind === 'side-chat') return { kind: 'sideChat', id: rest }
  const second = rest.indexOf(':')
  const [first, last] = [rest.slice(0, second), rest.slice(second + 1)]
  if (second < 0 || last === '') return null
  if (kind === 'file') return fileTab(last, first || undefined)
  if (kind === 'room-file' && first !== '') return { kind: 'roomFile', id: first, name: last }
  return null
}

export function fileTab(path: string, profile?: string, name = path.split(/[\\/]/).filter(Boolean).pop() ?? path): FileTab {
  return { kind: 'file', name, path, ...(profile !== undefined && { profile }) }
}

/** A file as `contact`'s pane has it: its own Bot isn't said, so a file is one tab whichever way you came to it. */
export function fileIn(contact: Contact, file: ShownFile): ShownFile {
  return file.kind === 'file' && file.profile !== undefined && contact.kind === 'agent' && file.profile === profileOf(contact) ? fileTab(file.path, undefined, file.name) : file
}

export const isFile = (tab: PaneTab): tab is ShownFile => tab.kind === 'file' || tab.kind === 'roomFile'

export const newTerminal = (): PaneTab => ({ kind: 'terminal', id: uuid() })

/** All of a pane's tabs, Space first. */
export function allTabs(pane: Pane): PaneTab[] {
  return [spaceTab, ...pane.tabs]
}

export function chosenTab(pane: Pane): PaneTab {
  return pane.tabs.find((tab) => tabKey(tab) === pane.chosen) ?? spaceTab
}

/** `tab` in view: the one that's there, or a new one at the end. */
export function withTab(pane: Pane, tab: PaneTab): Pane {
  const key = tabKey(tab)
  const isThere = tab.kind === 'space' || pane.tabs.some((item) => tabKey(item) === key)
  return { ...pane, chosen: key, tabs: isThere ? pane.tabs : [...pane.tabs, tab] }
}

/** Without the tab at `key`. The one to its right takes its place in view, else the one to its left, as in a browser. */
export function withoutTab(pane: Pane, key: string): Pane {
  const place = pane.tabs.findIndex((tab) => tabKey(tab) === key)
  if (place < 0) return pane
  const tabs = pane.tabs.filter((_, index) => index !== place)
  const next = tabs[place] ?? tabs[place - 1] ?? spaceTab
  return { ...pane, tabs, chosen: pane.chosen === key ? tabKey(next) : pane.chosen }
}

/** The tab at `key` moved to `place` among the tabs after Space. */
export function withTabAt(pane: Pane, key: string, place: number): Pane {
  const from = pane.tabs.findIndex((tab) => tabKey(tab) === key)
  const to = Math.min(Math.max(place, 0), pane.tabs.length - 1)
  if (from < 0 || from === to) return pane
  const tabs = [...pane.tabs]
  tabs.splice(to, 0, ...tabs.splice(from, 1))
  return { ...pane, tabs }
}

/** The tab `by` places on from the one in view, round from the last to the first. */
export function steppedTab(pane: Pane, by: number): PaneTab {
  const tabs = allTabs(pane)
  const place = tabs.findIndex((tab) => tabKey(tab) === tabKey(chosenTab(pane)))
  return tabs[(place + by + tabs.length) % tabs.length]
}

/** What this device kept of a pane, or `null` for something else: it may be from another version. */
export function paneFrom(value: unknown): Pane | null {
  if (typeof value !== 'object' || value === null) return null
  const kept = value as Partial<Record<keyof Pane, unknown>>
  if (!Array.isArray(kept.tabs)) return null
  const seen = new Set<string>()
  const tabs = kept.tabs.flatMap((item: unknown) => {
    const tab = tabFrom(item)
    if (tab === null || tab.kind === 'space' || seen.has(tabKey(tab))) return []
    seen.add(tabKey(tab))
    return [tab]
  })
  const chosen = typeof kept.chosen === 'string' && seen.has(kept.chosen) ? kept.chosen : 'space'
  return { isOpen: kept.isOpen === true, chosen, tabs }
}

function tabFrom(value: unknown): PaneTab | null {
  if (typeof value !== 'object' || value === null) return null
  const { kind, page, id, name, path, profile } = value as Record<string, unknown>
  const words = (text: unknown): text is string => typeof text === 'string' && text !== ''
  switch (kind) {
    case 'profile':
      return { kind, page: typeof page === 'string' ? page : '' }
    case 'space':
    case 'browser':
    case 'computer':
    case 'commands':
      return { kind }
    case 'terminal':
    case 'sideChat':
      return words(id) ? { kind, id } : null
    case 'file':
      return words(path) ? fileTab(path, words(profile) ? profile : undefined, words(name) ? name : undefined) : null
    case 'roomFile':
      return words(id) && words(name) ? { kind, id, name } : null
    default:
      return null
  }
}
