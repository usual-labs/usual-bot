/**
 * Port of UsualUI's menu-bar commands (AppCommands.swift), ChatShortcuts.swift's ⌘-held numbers and
 * Thread/TypingFocus.swift, for a page: one key listener on the window hands each shortcut in
 * `keyboard.ts` to whoever registered it last with `useShortcut`. A feature registers its own
 * (the thread its Stop, the composer its Dictate) the same way.
 */
import { useEffect, useRef, useState } from 'react'
import { pageMenu } from '@/features/shell/menuBar'
import { chatNumber, combosOf, holdsNumberKey, isAppleKeyboard, isPlain, matches, numberKey, type ShortcutId, shortcuts } from '@/features/shell/keyboard'
import { desktop } from '@/lib/desktop'
import { pushToTalkChoices } from '@/model/voice/pushToTalkKey'

/** Return `false` to leave the key to the browser after all. */
export type ShortcutHandler = (event: KeyboardEvent) => void | false

const registry = new Map<ShortcutId, Array<{ current: ShortcutHandler }>>()

/**
 * Runs `handler` when the shortcut `id` is pressed, while this component is mounted and `enabled`.
 * The last component to register a shortcut gets it.
 */
export function useShortcut(id: ShortcutId, handler: ShortcutHandler, enabled = true) {
  const ref = useRef(handler)
  useEffect(() => {
    ref.current = handler
  })
  useEffect(() => {
    if (!enabled) return
    const entry = { current: (event: KeyboardEvent) => ref.current(event) }
    const list = registry.get(id) ?? []
    list.push(entry)
    registry.set(id, list)
    pageMenu.setListening(id, true)
    return () => {
      const left = (registry.get(id) ?? []).filter((item) => item !== entry)
      if (left.length) registry.set(id, left)
      else registry.delete(id)
      pageMenu.setListening(id, left.length > 0)
    }
  }, [id, enabled])
}

/** A field, a text area or anything editable: plain keys type there. */
export function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  const tag = target.tagName
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true
  if (tag !== 'INPUT') return false
  const type = (target as HTMLInputElement).type
  return !['button', 'checkbox', 'radio', 'range', 'submit', 'reset', 'color', 'file'].includes(type)
}

/** A dialog, sheet or alert is up: one thing at a time, as the Mac's sheets are. */
export function isModalOpen(): boolean {
  return document.querySelector('[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]') !== null
}

/** Mounted once, by the shell: hands each key to its shortcut. */
export function useShortcutListener() {
  useEffect(() => {
    const apple = isAppleKeyboard()
    const listener = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || isModalOpen()) return
      const number = chatNumber(event)
      if (number !== null && registry.has('goToChat')) {
        if (run('goToChat', event) !== false) event.preventDefault()
        return
      }
      for (const id of registry.keys()) {
        const combo = combosOf(shortcuts[id], apple).find((item) => matches(item, event))
        if (!combo) continue
        if (isPlain(combo) && isEditable(event.target)) return
        if (run(id, event) !== false) {
          event.preventDefault()
          return
        }
      }
    }
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [])
}

function run(id: ShortcutId, event: KeyboardEvent): void | false {
  const list = registry.get(id)
  return list?.[list.length - 1]?.current(event)
}

/**
 * Usual Bot Desktop's menu bar: an item picked with the pointer does what its key does. Its keys
 * aren't registered with the menu, so a key still reaches the page once, through the listener above.
 */
export function useDesktopCommands() {
  useEffect(() => {
    if (!desktop) return
    return desktop.onCommand((command) => {
      if (pageMenu.picked(command) || isModalOpen()) return
      const [id, number] = command.split(':')
      if (!(id in shortcuts)) return
      // A chat by its place reads as ⌘ and that digit.
      run(id as ShortcutId, new KeyboardEvent('keydown', number ? { key: number, code: `Digit${number}`, metaKey: true } : undefined))
    })
  }, [])
}

/**
 * Whether ⌥ (Alt elsewhere; ⌘ in Usual Bot Desktop) is held by itself a moment, so the sidebar
 * shows the number that opens each chat. Long enough that ⌥-typed letters don't flash the
 * numbers; once they show, they stay while the key does, to go from chat to chat.
 */
export function useOptionHeld(): boolean {
  const [held, setHeld] = useState(false)
  useEffect(() => {
    let pending: ReturnType<typeof setTimeout> | null = null
    let shown = false
    const set = (value: boolean) => {
      if (pending) clearTimeout(pending)
      pending = null
      shown = value
      setHeld(value)
    }
    // ⌥ on the web, ⌘ in Usual Bot Desktop (Ctrl off a Mac).
    const apple = isAppleKeyboard()
    const modifier = numberKey === 'alt' ? 'Alt' : apple ? 'Meta' : 'Control'
    const alone = (event: KeyboardEvent) => holdsNumberKey(event, numberKey, apple)
    const down = (event: KeyboardEvent) => {
      // Right ⌥ held to talk isn't ⌥ held for a chat's number.
      if (!alone(event) || event.code === pushToTalkChoices.key) return set(false)
      if (event.key === modifier) {
        if (!shown && !pending) pending = setTimeout(() => set(true), 250)
      } else if (pending) {
        // A shortcut pressed straight away needs no numbers.
        clearTimeout(pending)
        pending = null
      }
    }
    const up = (event: KeyboardEvent) => {
      if (event.key === modifier || !alone(event)) set(false)
    }
    // Switching apps or tabs takes the key's release with it.
    const left = () => set(false)
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', left)
    window.addEventListener('pointerdown', left)
    return () => {
      if (pending) clearTimeout(pending)
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', left)
      window.removeEventListener('pointerdown', left)
    }
  }, [])
  return held
}

/**
 * Typing while nothing takes it goes into the message box, as after clicking a chat in the sidebar
 * (TypingFocus.swift). The box marks itself with `data-typing-target`; focus moves before the key
 * lands, so the letter goes in with it.
 */
export function useTypingFocus() {
  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || event.isComposing) return
      if (event.key.length !== 1 || event.key === ' ') return
      if (isEditable(event.target) || isModalOpen()) return
      const inside = event.target instanceof Element ? event.target.closest('[role="menu"], [role="listbox"], [role="dialog"], [cmdk-root]') : null
      if (inside) return
      const box = [...document.querySelectorAll<HTMLElement>('[data-typing-target]')].find((element) => element.offsetParent !== null)
      box?.focus()
    }
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [])
}
