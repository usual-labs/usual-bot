// @vitest-environment jsdom
/** Port of UsualTests/PushToTalkKeyTests.swift: holding the key, a tap of it, and what cancels it. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HoldKey, holdKeyChoices, PushToTalkChoices } from '@/model/voice/pushToTalkKey'

class FakeTalk {
  phase: { kind: string } = { kind: 'idle' }
  calls: string[] = []
  begin() {
    this.calls.push('begin')
    this.phase = { kind: 'listening' }
  }
  release() {
    this.calls.push('release')
    this.phase = { kind: 'sending' }
  }
  cancel() {
    this.calls.push('cancel')
    this.phase = { kind: 'idle' }
  }
}

const press = (code: string, key = code, repeat = false) => ({ code, key, repeat })

describe('the held key', () => {
  let talk: FakeTalk
  beforeEach(() => {
    vi.useFakeTimers()
    talk = new FakeTalk()
  })
  afterEach(() => vi.useRealTimers())

  it('listens once held a moment, and sends when let go', () => {
    const hold = new HoldKey('ControlRight', talk)
    expect(hold.down(press('ControlRight', 'Control'))).toBe(false)
    vi.advanceTimersByTime(199)
    expect(talk.calls).toEqual([])
    vi.advanceTimersByTime(1)
    expect(talk.calls).toEqual(['begin'])
    expect(hold.down(press('ControlRight', 'Control', true))).toBe(false)
    expect(hold.up(press('ControlRight', 'Control'))).toBe(true)
    expect(talk.calls).toEqual(['begin', 'release'])
  })

  it('leaves a tap alone, and waits longer for Right ⌥, which starts “@” on many layouts', () => {
    const hold = new HoldKey('AltRight', talk)
    hold.down(press('AltRight', 'Alt'))
    vi.advanceTimersByTime(300)
    expect(hold.up(press('AltRight', 'Alt'))).toBe(false)
    vi.advanceTimersByTime(1000)
    expect(talk.calls).toEqual([])
  })

  it('cancels on another key or a click, but lets the key through; Esc goes no further', () => {
    const hold = new HoldKey('MetaRight', talk)
    hold.down(press('MetaRight', 'Meta'))
    vi.advanceTimersByTime(200)
    expect(hold.down(press('ShiftLeft', 'Shift'))).toBe(false)
    expect(talk.calls).toEqual(['begin'])
    expect(hold.down(press('KeyK', 'k'))).toBe(false)
    expect(talk.calls).toEqual(['begin', 'cancel'])
    expect(hold.up(press('MetaRight', 'Meta'))).toBe(false)

    hold.down(press('MetaRight', 'Meta'))
    vi.advanceTimersByTime(200)
    expect(hold.down(press('Escape'))).toBe(true)
    hold.up(press('MetaRight', 'Meta'))

    hold.down(press('MetaRight', 'Meta'))
    vi.advanceTimersByTime(200)
    hold.interrupt()
    expect(talk.calls).toEqual(['begin', 'cancel', 'begin', 'cancel', 'begin', 'cancel'])
  })

  it('doesn’t start when a shortcut’s key comes before the moment is up', () => {
    const hold = new HoldKey('ControlRight', talk)
    hold.down(press('ControlRight', 'Control'))
    hold.down(press('KeyC', 'c'))
    vi.advanceTimersByTime(1000)
    expect(talk.calls).toEqual([])
  })

  it('takes AltGr’s Left Ctrl as part of Right Alt', () => {
    const hold = new HoldKey('AltRight', talk)
    hold.down(press('AltRight', 'AltGraph'))
    vi.advanceTimersByTime(400)
    hold.down(press('ControlLeft', 'Control'))
    expect(talk.calls).toEqual(['begin'])
  })

  it('cancels when the page loses the keyboard, and the next hold works', () => {
    const hold = new HoldKey('ControlRight', talk)
    hold.down(press('ControlRight', 'Control'))
    vi.advanceTimersByTime(200)
    hold.lost()
    hold.down(press('ControlRight', 'Control'))
    vi.advanceTimersByTime(200)
    expect(talk.calls).toEqual(['begin', 'cancel', 'begin'])
  })

  it('stays off while a password field has the keyboard', () => {
    const hold = new HoldKey('ControlRight', talk, () => false)
    hold.down(press('ControlRight', 'Control'))
    vi.advanceTimersByTime(1000)
    expect(talk.calls).toEqual([])
  })
})

describe('push to talk’s choices', () => {
  beforeEach(() => window.localStorage.clear())

  it('offers Right ⌘ only on a Mac keyboard', () => {
    expect(holdKeyChoices(true).map((choice) => choice.shortLabel)).toEqual(['Right ⌥', 'Right ⌘', 'Right ⌃'])
    expect(holdKeyChoices(false).map((choice) => choice.label)).toEqual(['Right Alt', 'Right Ctrl'])
  })

  it('keeps the key in this browser, and who hears you per gateway', () => {
    const choices = new PushToTalkChoices()
    expect(choices.key).toBeNull()
    choices.choose('AltRight')
    choices.setRecipient('demo-work', 'forge')
    choices.setReadsReply(true)
    const again = new PushToTalkChoices()
    expect(again.key).toBe('AltRight')
    expect(again.recipient('demo-work')).toBe('forge')
    expect(again.recipient('demo-home')).toBe('')
    expect(again.readsReply()).toBe(true)
    again.setRecipient('demo-work', '')
    again.choose(null)
    expect(window.localStorage.length).toBe(1)
  })
})
