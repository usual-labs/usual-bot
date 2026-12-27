/**
 * Port of App/macOS/QuickMessageShortcut.swift: Quick Message's key in any app. ⌥Space until you
 * record another, or ⌃⌥Space while something else has it; off if you turn it off.
 */
import type { DesktopQuickKey, DesktopQuickKeyChange } from '../../../Web/shared/desktopTrials.js'

/** A key as Electron takes it, and as menus show it. */
export interface QuickCombo {
  accelerator: string
  label: string
}

export const optionSpace: QuickCombo = { accelerator: 'Alt+Space', label: '⌥Space' }
const defaults: readonly QuickCombo[] = [optionSpace, { accelerator: 'Control+Alt+Space', label: '⌃⌥Space' }]

export interface QuickKeySettings {
  /** What you recorded; `null` for the default. */
  quickKey?: QuickCombo | null
  quickKeyOff?: boolean
}

export interface QuickKeyMac {
  /** `false` when macOS gives it to nobody else. */
  register(accelerator: string): boolean
  unregister(accelerator: string): void
  /** Whether something else has ⌥Space: Electron says yes to a key that's taken, and never hears it. */
  optionSpaceTaken(): Promise<boolean>
}

/** An accelerator from the page, before it's stored or registered: modifiers and one key. */
export function comboFrom(raw: unknown): QuickCombo | null {
  const { accelerator, label } = (raw ?? {}) as Partial<QuickCombo>
  if (typeof accelerator !== 'string' || typeof label !== 'string' || label.length > 20) return null
  if (!/^(?:(?:Control|Alt|Shift|Command)\+)+[A-Za-z0-9`\-=[\]\\;',./]+$/.test(accelerator)) return null
  return /(?:Control|Alt|Command)\+/.test(accelerator) ? { accelerator, label } : null
}

export class QuickKey {
  /** The key macOS gave us. */
  label: string | null = null
  problem: string | null = null
  private isRecording = false
  private registered: string | null = null
  private taking: Promise<void> | null = null

  constructor(
    private readonly mac: QuickKeyMac,
    private readonly settings: { get(): QuickKeySettings; set(change: QuickKeySettings): void },
    private readonly changed: () => void
  ) {}

  get state(): DesktopQuickKey {
    return { label: this.label, isOn: this.isOn, problem: this.problem }
  }

  private get isOn(): boolean {
    return this.settings.get().quickKeyOff !== true
  }

  /** Whether another look could give a better key: the one you'd rather have was taken. */
  get settled(): boolean {
    const { quickKey } = this.settings.get()
    return !this.isOn || this.label === (quickKey ?? optionSpace).label
  }

  /** Takes the key: at launch, and when the app comes forward, as whatever had it may have quit since. */
  take(): Promise<void> {
    this.taking ??= this.resume().finally(() => (this.taking = null))
    return this.taking
  }

  async change(change: DesktopQuickKeyChange) {
    await this.taking
    switch (change.to) {
      case 'recording':
        // Given up while you record, or pressing it again would open the panel.
        this.isRecording = true
        this.problem = null
        this.letGo()
        break
      case 'keep':
        if (!this.isRecording) return
        this.isRecording = false
        await this.take()
        break
      case 'off':
        this.isRecording = false
        this.letGo()
        this.problem = null
        this.label = null
        this.settings.set({ quickKeyOff: true })
        break
      case 'default':
        this.isRecording = false
        if (await this.register(defaults)) {
          this.problem = null
          this.settings.set({ quickKey: null, quickKeyOff: false })
        } else {
          await this.resume()
          this.problem = 'The default shortcuts are unavailable. Record another combination.'
        }
        break
      case 'combo': {
        this.isRecording = false
        const combo = comboFrom(change)
        if (combo && (await this.register([combo]))) {
          this.problem = null
          this.settings.set({ quickKey: combo, quickKeyOff: false })
        } else {
          await this.resume()
          this.problem = 'That shortcut is unavailable. Try adding Control or Command.'
        }
      }
    }
    this.changed()
  }

  private letGo() {
    if (this.registered) this.mac.unregister(this.registered)
    this.registered = null
  }

  private async resume() {
    this.problem = null
    if (this.isRecording) return
    if (!this.isOn) {
      this.letGo()
      this.label = null
      return
    }
    const { quickKey } = this.settings.get()
    if (!(await this.register(quickKey ? [quickKey] : defaults))) this.problem = 'The shortcut is unavailable. Record a different combination.'
    this.changed()
  }

  /** The first of `combos` macOS gives. Ours is given up first, or it would count as someone's. */
  private async register(combos: readonly QuickCombo[]): Promise<boolean> {
    this.letGo()
    this.label = null
    for (const combo of combos) {
      if (combo.accelerator === optionSpace.accelerator && (await this.mac.optionSpaceTaken())) continue
      if (!this.mac.register(combo.accelerator)) continue
      this.registered = combo.accelerator
      this.label = combo.label
      return true
    }
    return false
  }
}
