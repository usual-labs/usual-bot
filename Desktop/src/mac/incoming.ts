import { readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { DesktopIncoming } from '../../../Web/shared/desktopMac.js'

/** What the extensions open: only this app has it, whatever else takes `usualbot://` (scripts/app.mjs). */
const ownScheme = 'usualbotdesktop:'
/** The Mac app's, for when this app takes its place: macOS doesn't send them here yet. */
const schemes = [ownScheme, 'usualbot:']

export type OpenedLink =
  /** `usualbotdesktop://look`: an extension left something in the shared folder. */
  | { kind: 'look' }
  /** `usualbotdesktop://open/g/<gateway>/c/<Bot>`, as the widget's rows have: the page's address. `/` is wherever you were. */
  | { kind: 'open'; path: string }
  /** `usualbot://new`: the Mac's way to write to anyone is the ⌥Space panel. */
  | { kind: 'new' }
  /** What the page opens: a chat, a copied link, Waiting on you, a setup code. */
  | { kind: 'page'; link: string }

/** What a link macOS handed the app asks for. What was shared is never in one, and none sends anything. */
export function openedLink(link: string): OpenedLink | null {
  let url: URL
  try {
    url = new URL(link)
  } catch {
    return null
  }
  if (!schemes.includes(url.protocol)) return null
  switch (url.host.toLowerCase()) {
    case 'look':
      return url.protocol === ownScheme ? { kind: 'look' } : null
    case 'open':
      if (url.protocol !== ownScheme) return null
      return { kind: 'open', path: /^\/g\/[^/]+\/[cr]\/[^/]+$/.test(url.pathname) ? url.pathname : '/' }
    case 'new':
      return { kind: 'new' }
    case 'chat':
    case 'waiting':
    case 'setup':
      return { kind: 'page', link }
    default:
      return null
  }
}

/** Links that came before anything could open them: macOS hands the one that started the app over at once. */
export class LinkQueue {
  private waiting: string[] = []
  private open: ((link: string) => void) | null = null

  came(link: string) {
    if (this.open) this.open(link)
    else this.waiting = [...this.waiting, link].slice(-10)
  }

  /** Someone can open them now: those that waited first. */
  hand(open: (link: string) => void) {
    this.open = open
    for (const link of this.waiting.splice(0)) open(link)
  }
}

/** Older than this it was meant for another time. */
const forMs = 10 * 60_000
const mostBytes = 50 * 1024 * 1024
const mostText = 10_000

/**
 * What the Share menu left for the app in the folder it shares with its extensions
 * (Desktop/extensions): a folder each, with `item.json` written last and the files beside it. Each
 * is taken once.
 */
export function takeIncoming(folder: string, now = Date.now()): DesktopIncoming[] {
  let names: string[]
  try {
    names = readdirSync(folder)
  } catch {
    return []
  }
  const taken: Array<{ at: number; item: DesktopIncoming }> = []
  for (const name of names) {
    const path = join(folder, name)
    let written: number
    try {
      written = statSync(join(path, 'item.json')).mtimeMs
    } catch {
      // Still being written: `item.json` comes last. One that was never finished goes once it's old.
      try {
        if (now - statSync(path).mtimeMs > forMs) rmSync(path, { recursive: true, force: true })
      } catch {
        // Gone already.
      }
      continue
    }
    const item = now - written > forMs ? null : read(path)
    rmSync(path, { recursive: true, force: true })
    if (item) taken.push({ at: written, item })
  }
  return taken.sort((a, b) => a.at - b.at).map(({ item }) => item)
}

function read(path: string): DesktopIncoming | null {
  try {
    const raw = JSON.parse(readFileSync(join(path, 'item.json'), 'utf8')) as Record<string, unknown>
    const text = typeof raw.text === 'string' ? raw.text.slice(0, mostText) : ''
    let left = mostBytes
    const files = (Array.isArray(raw.files) ? raw.files : []).slice(0, 20).flatMap((name: unknown) => {
      // A name, never a path out of the folder.
      if (typeof name !== 'string' || name === '' || name.startsWith('.') || /[/\\]/.test(name)) return []
      const { size } = statSync(join(path, name))
      if (size > left) return []
      left -= size
      return [{ name, data: new Uint8Array(readFileSync(join(path, name))) }]
    })
    if (text.trim() === '' && files.length === 0) return null
    const to = (raw.to ?? null) as Partial<NonNullable<DesktopIncoming['to']>> | null
    const isPicked = typeof to?.chat === 'string' && typeof to.gateway === 'string'
    return { text, files, to: isPicked ? { chat: to.chat!, gateway: to.gateway!, name: typeof to.name === 'string' ? to.name : 'That chat' } : null }
  } catch {
    return null
  }
}
