import { readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { DesktopIncoming } from '../../../Web/shared/desktopTrials.js'

/** The trial's own link type, apart from the Mac app's (scripts/app.mjs has macOS send them here). */
const scheme = 'usualbotdesktop:'

/** The chat a link asks to show, as the page's address: `usualbotdesktop://open/g/<gateway>/c/<Bot>`. `/` is wherever you were. */
export function chatIn(link: string): string | null {
  try {
    const url = new URL(link)
    if (url.protocol !== scheme || url.host !== 'open') return null
    return /^\/g\/[^/]+\/[cr]\/[^/]+$/.test(url.pathname) ? url.pathname : '/'
  } catch {
    return null
  }
}

/** Older than this it was meant for another time. */
const forMs = 10 * 60_000
const mostBytes = 50 * 1024 * 1024
const mostText = 10_000

/**
 * What the Share menu and Shortcuts left for the app in the folder it shares with its extensions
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
    return { from: raw.from === 'shortcut' ? 'shortcut' : 'share', text, files, bot: typeof raw.bot === 'string' && raw.bot !== '' ? raw.bot : null }
  } catch {
    return null
  }
}
