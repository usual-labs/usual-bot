/**
 * What Usual Bot Desktop's menu bar can do in this page now (UsualUI/AppCommands.swift's focused
 * values): an item is on while something here listens for its shortcut (`useShortcut`), and the ones
 * that change say so with `useMenuWords`. In a browser there's no menu bar and nothing is sent.
 */
import { useEffect } from 'react'
import type { DesktopMenuChoice, DesktopMenuState } from '@shared/desktop'
import type { MenuEntry } from '@/components/menu'
import { openSheets } from '@/components/sheets'
import type { ShortcutId } from '@/features/shell/keyboard'
import { appLock } from '@/lib/appLock'
import { desktop } from '@/lib/desktop'

/** An open picture or table, which takes View's zoom from the window. */
export interface PageZoom {
  in(): void
  out(): void
  reset(): void
}

interface Words {
  label?: string
  ticked?: boolean
}

export class PageMenu {
  private readonly listening = new Set<ShortcutId>()
  private readonly words = new Map<ShortcutId, Words>()
  private chats: string[] = []
  /** The open chat's notification choices, read as they are now. */
  private notifications: (() => MenuEntry[]) | null = null
  private readonly zooms: PageZoom[] = []
  private last = ''
  private waiting = false

  constructor(private readonly send: ((state: DesktopMenuState) => void) | null) {
    if (!send) return
    openSheets.subscribe(() => this.changed())
    appLock.subscribe(() => this.changed())
  }

  setListening(id: ShortcutId, on: boolean) {
    if (on === this.listening.has(id)) return
    if (on) this.listening.add(id)
    else this.listening.delete(id)
    this.changed()
  }

  setWords(id: ShortcutId, words: Words | null) {
    if (words) this.words.set(id, words)
    else this.words.delete(id)
    this.changed()
  }

  setChats(names: string[]) {
    this.chats = names
    this.changed()
  }

  setNotifications(read: (() => MenuEntry[]) | null) {
    this.notifications = read
    this.changed()
  }

  /** The newest open picture or table has the zoom. Returns what gives it back. */
  takeZoom(zoom: PageZoom): () => void {
    this.zooms.push(zoom)
    this.changed()
    return () => {
      this.zooms.splice(this.zooms.indexOf(zoom), 1)
      this.changed()
    }
  }

  get state(): DesktopMenuState {
    // Shortcuts wait for a sheet over the page to close, so the menu's items do too.
    const covered = openSheets.count > 0 || appLock.isLocked
    const listening = covered ? [] : [...this.listening]
    return {
      on: listening,
      ticked: [...this.words].flatMap(([id, words]) => (words.ticked ? [id] : [])),
      labels: Object.fromEntries([...this.words].flatMap(([id, words]) => (words.label === undefined ? [] : [[id, words.label]]))),
      chats: listening.includes('goToChat') ? this.chats.slice(0, 9) : [],
      notifications: this.notifications && !covered ? choicesOf(this.notifications()) : [],
      zoomsPage: this.zooms.length === 0
    }
  }

  /** A choice from the menu bar that isn't a shortcut. `false` when it's one, for the caller to run. */
  picked(command: string): boolean {
    if (appLock.isLocked) return true
    const [kind, rest] = [command.slice(0, command.indexOf(':')), command.slice(command.indexOf(':') + 1)]
    if (kind === 'zoom') {
      const zoom = this.zooms[this.zooms.length - 1]
      if (zoom && (rest === 'in' || rest === 'out' || rest === 'reset')) zoom[rest]()
      return true
    }
    if (kind === 'notifications') {
      const entry = this.notifications && entryAt(this.notifications(), rest)
      if (entry?.kind === 'item' && !entry.disabled) entry.onSelect()
      // The tick moves once the choice is kept.
      this.changed()
      return true
    }
    return false
  }

  /** Sends once for all of a render's changes. */
  changed() {
    if (!this.send || this.waiting) return
    this.waiting = true
    setTimeout(() => {
      this.waiting = false
      const { state } = this
      const words = JSON.stringify(state)
      if (words === this.last) return
      this.last = words
      this.send?.(state)
    }, 30)
  }
}

/** A menu's entries as plain data, each choice named by its place: "3", or "5.1" inside a submenu. */
export function choicesOf(entries: MenuEntry[], path: number[] = []): DesktopMenuChoice[] {
  return entries.flatMap((entry, index): DesktopMenuChoice[] => {
    const place = [...path, index]
    switch (entry.kind) {
      case 'separator':
        return [{}]
      case 'note':
        return [{ label: entry.label }]
      case 'palette':
        return []
      case 'sub':
        return [{ label: entry.label, ...(entry.disabled && { off: true }), entries: choicesOf(entry.entries, place) }]
      case 'item':
        return [{ id: place.join('.'), label: entry.label, ...(entry.checked !== undefined && { ticked: entry.checked }), ...(entry.disabled && { off: true }) }]
    }
  })
}

function entryAt(entries: MenuEntry[], id: string): MenuEntry | null {
  const [first, ...rest] = id.split('.').map(Number)
  const entry = entries[first]
  if (!entry) return null
  if (!rest.length) return entry
  return entry.kind === 'sub' ? entryAt(entry.entries, rest.join('.')) : null
}

export const pageMenu = new PageMenu(desktop?.setMenu ? (state) => desktop!.setMenu!(state) : null)

/** The menu bar's words for `id` while this shows: "Hide Terminal", a tick. */
export function useMenuWords(id: ShortcutId, words: Words) {
  const { label, ticked } = words
  useEffect(() => {
    pageMenu.setWords(id, { label, ticked })
    return () => pageMenu.setWords(id, null)
  }, [id, label, ticked])
}

/** View's Zoom In, Zoom Out and Actual Size for a picture or table while it's open. */
export function usePageZoom(zoom: PageZoom) {
  const { in: zoomIn, out, reset } = zoom
  useEffect(() => pageMenu.takeZoom({ in: () => zoomIn(), out: () => out(), reset: () => reset() }))
}
