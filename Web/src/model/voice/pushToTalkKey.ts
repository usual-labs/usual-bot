/**
 * Port of App/macOS/PushToTalkKey.swift, HoldKey.swift and PushToTalkSettings.swift's choices, for
 * a page: which key you hold, how long before it counts, what cancels it, and who hears you.
 *
 * The Mac hears the key in any app, with Input Monitoring. A page hears keys only while it has the
 * keyboard, so here push to talk works only while Usual Bot's tab or window is in front. Browsers
 * don't see Fn, and the Windows key is the system's, so those aren't offered.
 */
import { local } from '@/lib/storage'
import { Observable } from '@/model/observable'
import type { PushToTalkSettings } from '@/model/voice/pushToTalk'

/** `KeyboardEvent.code` of the keys you can hold: right-hand modifiers, which no browser keeps for itself. */
export type HoldKeyCode = 'AltRight' | 'MetaRight' | 'ControlRight'

export interface HoldKeyChoice {
  code: HoldKeyCode
  label: string
  /** For "Let go of Right ⌥ to send". */
  shortLabel: string
}

export function holdKeyChoices(apple: boolean): HoldKeyChoice[] {
  if (apple) {
    return [
      { code: 'AltRight', label: 'Right ⌥ Option', shortLabel: 'Right ⌥' },
      { code: 'MetaRight', label: 'Right ⌘ Command', shortLabel: 'Right ⌘' },
      { code: 'ControlRight', label: 'Right ⌃ Control', shortLabel: 'Right ⌃' }
    ]
  }
  return [
    { code: 'AltRight', label: 'Right Alt', shortLabel: 'Right Alt' },
    { code: 'ControlRight', label: 'Right Ctrl', shortLabel: 'Right Ctrl' }
  ]
}

const storageKeys = { key: 'pushToTalkKey', recipient: 'pushToTalkRecipient', readsReply: 'pushToTalkReadsReply' }

/** Settings › General › Push to Talk, kept per browser; the recipient per gateway, as Bots are. */
export class PushToTalkChoices extends Observable implements PushToTalkSettings {
  /** Set in Usual Bot Desktop, which has Quick Message. */
  lastRecipient?: (gatewayId: string) => string | null

  get key(): HoldKeyCode | null {
    return local.get(storageKeys.key) as HoldKeyCode | null
  }

  /** Chooses the key, or turns push to talk off with `null`. */
  choose(code: HoldKeyCode | null) {
    local.set(storageKeys.key, code)
    this.changed()
  }

  recipient(gatewayId: string): string {
    return local.get(`${storageKeys.recipient}.${gatewayId}`) ?? ''
  }

  /** `""` follows the chat on screen. */
  setRecipient(gatewayId: string, id: string) {
    local.set(`${storageKeys.recipient}.${gatewayId}`, id === '' ? null : id)
    this.changed()
  }

  readsReply(): boolean {
    return local.get(storageKeys.readsReply) === '1'
  }

  setReadsReply(on: boolean) {
    local.set(storageKeys.readsReply, on ? '1' : null)
    this.changed()
  }
}

export const pushToTalkChoices = new PushToTalkChoices()

export interface HoldKeyEvent {
  code: string
  key: string
  repeat: boolean
}

interface Talk {
  readonly phase: { kind: string }
  begin(): void
  release(): void
  cancel(): void
}

/** Keys that only change others: holding ⇧ with the key isn't a press of another key, as on the Mac. */
const modifiers = new Set(['Shift', 'Control', 'Alt', 'AltGraph', 'Meta', 'CapsLock', 'Fn', 'FnLock', 'Hyper', 'Super', 'OS'])

/**
 * The held key's events, turned into begin, release and cancel. Held long enough it's push to talk;
 * shorter is a tap, or the start of a shortcut, and the microphone stays off. `down` and `up` say
 * whether the page should keep the event to itself.
 */
export class HoldKey {
  private arming: ReturnType<typeof setTimeout> | null = null
  private held = false

  constructor(
    readonly code: HoldKeyCode,
    private readonly talk: Talk,
    /** False while a password field has the keyboard: letting go could send what was heard of it. */
    private readonly canStart: () => boolean = () => true
  ) {}

  /** Right ⌥ (AltGr elsewhere) is often held a moment before a letter, for "@" or "€" on many layouts. */
  get delay(): number {
    return this.code === 'AltRight' ? 400 : 200
  }

  down(event: HoldKeyEvent): boolean {
    if (event.code === this.code) {
      if (event.repeat || this.held) return false
      this.held = true
      this.clearArming()
      if (!this.canStart()) return false
      this.arming = setTimeout(() => {
        this.arming = null
        if (this.held) this.talk.begin()
      }, this.delay)
      return false
    }
    // AltGr on Windows comes as Left Ctrl with Right Alt.
    if (this.code === 'AltRight' && event.code === 'ControlLeft') return false
    if (modifiers.has(event.key)) return false
    // Esc, or the key was part of a shortcut: nothing is sent, and the shortcut still works. Esc
    // that cancels goes no further, so it doesn't also close what's open.
    return this.interrupt() && event.key === 'Escape'
  }

  up(event: HoldKeyEvent): boolean {
    if (event.code !== this.code) return false
    this.held = false
    if (this.arming) {
      this.clearArming()
      return false
    }
    if (this.talk.phase.kind !== 'listening') return false
    this.talk.release()
    // Firefox would show its menu bar when Alt comes up alone.
    return true
  }

  /** A click, or another key: nothing is sent. A message already let go of is still on its way. */
  interrupt(): boolean {
    this.clearArming()
    if (this.talk.phase.kind !== 'listening') return false
    this.talk.cancel()
    return true
  }

  /** The page lost the keyboard, so the key's release won't come. */
  lost() {
    this.held = false
    this.interrupt()
  }

  stop() {
    this.held = false
    this.clearArming()
  }

  private clearArming() {
    if (this.arming) clearTimeout(this.arming)
    this.arming = null
  }
}
