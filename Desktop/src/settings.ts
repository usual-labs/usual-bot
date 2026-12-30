import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { Rect } from './bounds.js'
import type { SavedChat } from './chatWindows.js'

/** What the app itself remembers, beside the page's own storage: the window's place, the zoom and where the screens come from. */
export interface DesktopSettings {
  bounds?: Rect
  maximized?: boolean
  zoom?: number
  /** What was in windows of its own, for the next launch (`chatWindows.ts`). */
  chats?: SavedChat[]
  /** The front door's port, kept so the page's storage is still there next launch (`frontDoor.ts`). */
  port?: number
  /** The server the screens come from, while it isn't the app itself, and those chosen before. */
  page?: string | null
  pages?: string[]
  /** Quick Message's recorded key, and whether it's off (mac/quickKey.ts). */
  quickKey?: { accelerator: string; label: string } | null
  quickKeyOff?: boolean
  /** Push to talk's key in other apps, and the permissions macOS was already asked for (mac/). */
  talkKey?: string | null
  asked?: string[]
  /** Settings › General › Diagnostics: the log is off until you turn it on, crash reports on until you turn them off. */
  records?: boolean
  keepsCrashes?: boolean
  /** The Electron whose graphics kept crashing: with it, the app starts without the graphics chip (graphics.ts). */
  graphicsOffFor?: string | null
  /** Settings › General's switches, on unless `false` (choices.ts). */
  spellCheck?: boolean
  menuBar?: boolean
  autoUpdate?: boolean
  /** This one is off unless `true`. */
  betas?: boolean
  /** The day this Mac last counted among those on its version, in UTC (updates.ts). */
  counted?: { day: string; version: string }
}

export class SettingsFile {
  private value: DesktopSettings
  private timer: ReturnType<typeof setTimeout> | null = null

  constructor(private readonly path: string) {
    try {
      const parsed = JSON.parse(readFileSync(path, 'utf8')) as unknown
      this.value = parsed && typeof parsed === 'object' ? (parsed as DesktopSettings) : {}
    } catch {
      this.value = {}
    }
  }

  get(): DesktopSettings {
    return this.value
  }

  /** Saved a moment later, so dragging the window doesn't write on every step. */
  set(change: Partial<DesktopSettings>) {
    this.value = { ...this.value, ...change }
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => this.flush(), 500)
  }

  flush() {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    try {
      mkdirSync(dirname(this.path), { recursive: true })
      const temporary = `${this.path}.tmp`
      writeFileSync(temporary, JSON.stringify(this.value, null, 2))
      renameSync(temporary, this.path)
    } catch (error) {
      console.error('[usual-bot] Couldn’t save the window’s place:', error instanceof Error ? error.message : error)
    }
  }
}
