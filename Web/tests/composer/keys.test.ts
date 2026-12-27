/** What Return, the arrows, Tab and Escape do in the message box (src/features/composer/keys.ts). */
import { describe, expect, it } from 'vitest'
import { boxKeyDecision, type BoxKeyState, type KeyPress, replyFieldSubmits } from '@/features/composer/keys'
import { sendShortcut } from '@/features/composer/sendKey'

function press(key: string, modifiers: Partial<Omit<KeyPress, 'key'>> = {}): KeyPress {
  return { key, shiftKey: false, altKey: false, metaKey: false, ctrlKey: false, isComposing: false, ...modifiers }
}

const box: BoxKeyState = { menuCount: 0, returnPicks: false, commandReturn: false, touch: false, editing: false, quotes: 0 }
const mac = true
const windows = false

describe('Return', () => {
  it('sends, Shift-Return starts a line, and ⌥Return queues', () => {
    expect(boxKeyDecision(press('Enter'), box, mac)).toEqual({ kind: 'send', queueing: false })
    expect(boxKeyDecision(press('Enter', { shiftKey: true }), box, mac)).toEqual({ kind: 'lineBreak' })
    expect(boxKeyDecision(press('Enter', { altKey: true }), box, mac)).toEqual({ kind: 'send', queueing: true })
  })

  it('sends only with ⌘ (Ctrl elsewhere) when Settings says so', () => {
    const commandReturn = { ...box, commandReturn: true }
    expect(boxKeyDecision(press('Enter'), commandReturn, mac)).toEqual({ kind: 'lineBreak' })
    expect(boxKeyDecision(press('Enter', { metaKey: true }), commandReturn, mac)).toEqual({ kind: 'send', queueing: false })
    expect(boxKeyDecision(press('Enter', { metaKey: true }), commandReturn, windows)).toEqual({ kind: 'lineBreak' })
    expect(boxKeyDecision(press('Enter', { ctrlKey: true }), commandReturn, windows)).toEqual({ kind: 'send', queueing: false })
  })

  it('sends with the keypad’s Enter, however Return is set', () => {
    const keypad = press('Enter', { code: 'NumpadEnter' })
    expect(boxKeyDecision(keypad, { ...box, commandReturn: true }, mac)).toEqual({ kind: 'send', queueing: false })
    expect(boxKeyDecision(keypad, { ...box, touch: true }, mac)).toEqual({ kind: 'send', queueing: false })
    expect(boxKeyDecision({ ...keypad, isComposing: true }, box, mac)).toEqual({ kind: 'ignore' })
  })

  it('starts a line by touch, as on iPhone, where the button sends', () => {
    const touch = { ...box, touch: true }
    expect(boxKeyDecision(press('Enter'), touch, mac)).toEqual({ kind: 'ignore' })
    expect(boxKeyDecision(press('Enter', { metaKey: true }), touch, mac)).toEqual({ kind: 'send', queueing: false })
  })

  it('picks from the menu before sending, unless the pick adds nothing', () => {
    expect(boxKeyDecision(press('Enter'), { ...box, menuCount: 3, returnPicks: true }, mac)).toEqual({ kind: 'pick' })
    expect(boxKeyDecision(press('Enter'), { ...box, menuCount: 3, returnPicks: false }, mac)).toEqual({ kind: 'send', queueing: false })
  })

  it('leaves an input method’s Return to it', () => {
    expect(boxKeyDecision(press('Enter', { isComposing: true }), box, mac)).toEqual({ kind: 'ignore' })
    // Safari ends the composition before the Return that picks a candidate, which then says 229.
    expect(boxKeyDecision(press('Enter', { keyCode: 229 }), box, mac)).toEqual({ kind: 'ignore' })
    expect(replyFieldSubmits(press('Enter', { keyCode: 229 }), false, false, mac)).toBe(false)
  })
})

describe('the menu', () => {
  const menu = { ...box, menuCount: 4, returnPicks: true }
  it('moves with the arrows, picks with Tab and closes with Escape', () => {
    expect(boxKeyDecision(press('ArrowDown'), menu, mac)).toEqual({ kind: 'move', by: 1 })
    expect(boxKeyDecision(press('ArrowUp'), menu, mac)).toEqual({ kind: 'move', by: -1 })
    expect(boxKeyDecision(press('Tab'), menu, mac)).toEqual({ kind: 'pick' })
    expect(boxKeyDecision(press('Tab', { shiftKey: true }), menu, mac)).toEqual({ kind: 'ignore' })
    expect(boxKeyDecision(press('Escape'), { ...menu, editing: true }, mac)).toEqual({ kind: 'closeMenu' })
  })

  it('leaves the arrows to the field with no menu', () => {
    expect(boxKeyDecision(press('ArrowUp'), box, mac)).toEqual({ kind: 'ignore' })
    expect(boxKeyDecision(press('Tab'), box, mac)).toEqual({ kind: 'ignore' })
  })
})

describe('Escape', () => {
  it('stops editing, then drops the newest quote', () => {
    expect(boxKeyDecision(press('Escape'), { ...box, editing: true, quotes: 2 }, mac)).toEqual({ kind: 'stopEditing' })
    expect(boxKeyDecision(press('Escape'), { ...box, quotes: 2 }, mac)).toEqual({ kind: 'dropQuote' })
    expect(boxKeyDecision(press('Escape'), box, mac)).toEqual({ kind: 'ignore' })
  })
})

describe('the reply field beside a quote', () => {
  it('keeps the reply with Return, as the box sends', () => {
    expect(replyFieldSubmits(press('Enter'), false, false, mac)).toBe(true)
    expect(replyFieldSubmits(press('Enter', { shiftKey: true }), false, false, mac)).toBe(false)
    expect(replyFieldSubmits(press('Enter'), true, false, mac)).toBe(false)
    expect(replyFieldSubmits(press('Enter', { metaKey: true }), true, false, mac)).toBe(true)
    expect(replyFieldSubmits(press('Enter'), false, true, mac)).toBe(false)
  })
})

describe('sendShortcut', () => {
  it('shows Send on the shortcut sheet as Settings has it', () => {
    expect(sendShortcut(false, true)).toEqual({ keys: ['↵'], hint: '⇧↵ for a new line' })
    expect(sendShortcut(true, true)).toEqual({ keys: ['⌘↵'], hint: '↵ for a new line' })
    expect(sendShortcut(true, false)).toEqual({ keys: ['Ctrl+Enter'], hint: 'Enter for a new line' })
  })
})
