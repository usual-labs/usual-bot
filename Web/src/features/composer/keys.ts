/**
 * Port of the key handling in UsualUI/Thread/MessageBox.swift (`onKeyPress` on the field) and
 * ReplyField.swift, as decisions a test can check: what Return, the arrows, Tab and Escape do in
 * the message box, given what's open around it.
 *
 * On the Mac, Return sends and Shift-Return starts a line, or ⌘Return sends when Settings says so;
 * ⌥Return queues. On iPhone Return starts a line and the button sends: the web follows that where
 * the page is used by touch, where the keyboard on screen has no Shift-Return.
 */

export interface KeyPress {
  key: string
  /** `NumpadEnter` is the keypad's Enter, and Fn-Return. */
  code?: string
  shiftKey: boolean
  altKey: boolean
  metaKey: boolean
  ctrlKey: boolean
  /** An input method is composing (Japanese, Chinese…): its Return is the method's own. */
  isComposing: boolean
  /** 229 while an input method has the key, also on the Return that picks a candidate in Safari, which ends the composition first. */
  keyCode?: number
}

const composing = (press: KeyPress) => press.isComposing || press.keyCode === 229

export interface BoxKeyState {
  /** Rows in the `/` or `@` menu. */
  menuCount: number
  /** Return picks the highlighted row rather than sending (`returnPicks`). */
  returnPicks: boolean
  /** Settings › General: send with ⌘Return (Ctrl+Enter elsewhere). */
  commandReturn: boolean
  /** The page is used by touch: Return starts a line, as on iPhone. */
  touch: boolean
  /** A message of yours is being edited. */
  editing: boolean
  /** Quotes wait above the box; Escape drops the newest. */
  quotes: number
}

export type KeyDecision =
  | { kind: 'ignore' }
  | { kind: 'pick' }
  | { kind: 'move'; by: 1 | -1 }
  | { kind: 'closeMenu' }
  | { kind: 'send'; queueing: boolean }
  | { kind: 'lineBreak' }
  | { kind: 'stopEditing' }
  | { kind: 'dropQuote' }

const ignore: KeyDecision = { kind: 'ignore' }

/** The box's own modifier for sending: ⌘ on a Mac, Ctrl elsewhere. */
function hasCommand(press: KeyPress, apple: boolean): boolean {
  return apple ? press.metaKey : press.ctrlKey
}

export function boxKeyDecision(press: KeyPress, state: BoxKeyState, apple: boolean): KeyDecision {
  if (composing(press)) return ignore
  const menu = state.menuCount > 0
  switch (press.key) {
    case 'Enter': {
      // Menu completion wins over sending.
      if (!press.shiftKey && menu && state.returnPicks) return { kind: 'pick' }
      // The keypad's Enter sends, however Settings has Return.
      if (press.code === 'NumpadEnter' && !press.shiftKey) return { kind: 'send', queueing: press.altKey }
      if (state.touch) {
        // iPhone: Return starts a line, and the button sends; a hardware keyboard's ⌘Return still sends.
        return hasCommand(press, apple) ? { kind: 'send', queueing: false } : ignore
      }
      if (!press.shiftKey && (!state.commandReturn || hasCommand(press, apple))) return { kind: 'send', queueing: press.altKey }
      // Shift-Return, or Return when ⌘Return sends: the field's own line break.
      return { kind: 'lineBreak' }
    }
    case 'ArrowDown':
      return menu ? { kind: 'move', by: 1 } : ignore
    case 'ArrowUp':
      return menu ? { kind: 'move', by: -1 } : ignore
    case 'Tab':
      return menu && !press.shiftKey ? { kind: 'pick' } : ignore
    case 'Escape':
      // The menu first, then the edit, then the newest quote, as their chips' Escape on the Mac.
      if (menu) return { kind: 'closeMenu' }
      if (state.editing) return { kind: 'stopEditing' }
      if (state.quotes > 0) return { kind: 'dropQuote' }
      return ignore
    default:
      return ignore
  }
}

/** The reply field beside a quote: Return keeps the reply (⌘Return when that's how you send), Shift-Return starts a line. */
export function replyFieldSubmits(press: KeyPress, commandReturn: boolean, touch: boolean, apple: boolean): boolean {
  if (press.key !== 'Enter' || composing(press) || press.shiftKey) return false
  if (touch) return hasCommand(press, apple)
  return !commandReturn || hasCommand(press, apple)
}

/** Whether the page is mostly used by touch, where Return starts a line. */
export function usesTouch(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches
}
