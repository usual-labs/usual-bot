/** Settings › General's Mac switches (src/choices.ts). */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { DesktopChoices } from '../../Web/shared/desktopMac.js'
import { choiceChange, choicesOf, startChoices } from '../src/choices.js'
import type { PageIPC } from '../src/fromPage.js'
import type { DesktopSettings } from '../src/settings.js'

describe('the Mac’s switches', () => {
  it('are each on until turned off, and betas off until turned on', () => {
    assert.deepEqual(choicesOf({}), { spellCheck: true, menuBar: true, autoUpdate: true, betas: false })
    assert.deepEqual(choicesOf({ menuBar: false, betas: true }), { spellCheck: true, menuBar: false, autoUpdate: true, betas: true })
  })

  it('take only known switches, as true or false', () => {
    assert.deepEqual(choiceChange({ spellCheck: false, menuBar: 'no', other: true }), { spellCheck: false })
    assert.deepEqual(choiceChange(null), {})
  })

  it('are kept and done at once, and at start', async () => {
    const handlers = new Map<string, (raw: unknown) => unknown>()
    const ipc = { handle: (name: string, _fallback: unknown, run: (raw: unknown) => unknown) => void handlers.set(name, run) } as unknown as PageIPC
    let settings: DesktopSettings = { autoUpdate: false }
    const applied: DesktopChoices[] = []
    startChoices(ipc, { get: () => settings, set: (change) => (settings = { ...settings, ...change }) }, (choices) => applied.push(choices))
    assert.deepEqual(applied, [{ spellCheck: true, menuBar: true, autoUpdate: false, betas: false }])
    assert.deepEqual(await handlers.get('desktop:choose')!({ menuBar: false }), { spellCheck: true, menuBar: false, autoUpdate: false, betas: false })
    assert.equal(settings.menuBar, false)
    assert.equal(applied.length, 2)
    assert.deepEqual(await handlers.get('desktop:choices')!(undefined), applied[1])
  })
})
