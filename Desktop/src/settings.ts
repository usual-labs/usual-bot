import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { Rect } from './bounds.js'

/** What the app itself remembers, beside the page's own storage: the window's place and the zoom. */
export interface DesktopSettings {
  bounds?: Rect
  maximized?: boolean
  zoom?: number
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
      console.error('[usual-bot-desktop] Couldn’t save the window’s place:', error instanceof Error ? error.message : error)
    }
  }
}
