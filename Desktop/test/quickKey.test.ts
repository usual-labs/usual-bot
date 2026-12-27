/** Port of App/macOS/QuickMessageShortcut.swift's behaviour: which key Quick Message has, and what's said when it can't. */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { comboFrom, QuickKey, type QuickKeySettings } from '../src/mac/quickKey.js'

function made(options: { taken?: string[]; saved?: QuickKeySettings } = {}) {
  const taken = new Set(options.taken)
  const held = new Set<string>()
  let saved: QuickKeySettings = options.saved ?? {}
  const key = new QuickKey(
    {
      register: (accelerator) => {
        // Electron says yes to ⌥Space even when it's taken.
        if (taken.has(accelerator) && accelerator !== 'Alt+Space') return false
        held.add(accelerator)
        return true
      },
      unregister: (accelerator) => held.delete(accelerator),
      optionSpaceTaken: async () => taken.has('Alt+Space')
    },
    { get: () => saved, set: (change) => (saved = { ...saved, ...change }) },
    () => undefined
  )
  return { key, held, taken, saved: () => saved }
}

const optionB = { to: 'combo', accelerator: 'Alt+B', label: '⌥B' } as const

describe('Quick Message’s key', () => {
  it('is ⌥Space, or ⌃⌥Space while something else has it', async () => {
    const free = made()
    await free.key.take()
    assert.deepEqual(free.key.state, { label: '⌥Space', isOn: true, problem: null })
    assert.equal(free.key.settled, true)
    const { key, taken, held } = made({ taken: ['Alt+Space'] })
    await key.take()
    assert.equal(key.label, '⌃⌥Space')
    assert.equal(key.settled, false)
    // The other app quit.
    taken.clear()
    await key.take()
    assert.equal(key.label, '⌥Space')
    assert.deepEqual([...held], ['Alt+Space'])
  })
  it('is the one you record, kept for the next launch', async () => {
    const { key, held, saved } = made()
    await key.take()
    await key.change({ to: 'recording' })
    assert.deepEqual([...held], [])
    await key.change(optionB)
    assert.equal(key.label, '⌥B')
    assert.deepEqual([...held], ['Alt+B'])
    const next = made({ saved: saved() })
    await next.key.take()
    assert.equal(next.key.label, '⌥B')
  })
  it('stays as it was when recording ends with no key, or with one that’s taken', async () => {
    const { key, held, saved } = made({ taken: ['Alt+B'] })
    await key.take()
    await key.change({ to: 'recording' })
    await key.change({ to: 'keep' })
    assert.equal(key.label, '⌥Space')
    await key.change({ to: 'recording' })
    await key.change(optionB)
    assert.deepEqual(key.state, { label: '⌥Space', isOn: true, problem: 'That shortcut is unavailable. Try adding Control or Command.' })
    assert.deepEqual([...held], ['Alt+Space'])
    assert.equal(saved().quickKey, undefined)
  })
  it('can be off, and on again as the default', async () => {
    const { key, held } = made({ saved: { quickKey: { accelerator: 'Alt+B', label: '⌥B' } } })
    await key.take()
    await key.change({ to: 'off' })
    assert.deepEqual(key.state, { label: null, isOn: false, problem: null })
    assert.deepEqual([...held], [])
    assert.equal(key.settled, true)
    await key.change({ to: 'default' })
    assert.equal(key.label, '⌥Space')
    assert.equal(key.state.isOn, true)
  })
  it('says so when none can be had', async () => {
    const { key } = made({ taken: ['Alt+Space', 'Control+Alt+Space'] })
    await key.take()
    assert.equal(key.problem, 'The shortcut is unavailable. Record a different combination.')
    await key.change({ to: 'default' })
    assert.equal(key.problem, 'The default shortcuts are unavailable. Record another combination.')
  })
  it('takes only a key with Control, Option or Command from the page', () => {
    assert.deepEqual(comboFrom({ accelerator: 'Control+Shift+F5', label: '⌃⇧F5' }), { accelerator: 'Control+Shift+F5', label: '⌃⇧F5' })
    for (const accelerator of ['B', 'Shift+B', 'Alt+', 'Alt+B C', 'Hyper+B', 3]) assert.equal(comboFrom({ accelerator, label: 'x' }), null)
  })
})
