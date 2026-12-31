/** A chat's side pane: what opening, closing and moving a tab does, and what this device keeps of it. */
import { describe, expect, it } from 'vitest'
import { Panes, type PaneStore } from '@/model/pane/panes'
import type { Contact } from '@/model/contact'
import { allTabs, artifactIn, artifactTab, chosenTab, emptyPane, fileIn, fileTab, type Pane, paneFrom, type PaneTab, steppedTab, tabKey, tabOfKey, withoutSeen, widgetIn, widgetTab, withoutTab, withQuietTab, withTab, withTabAt } from '@/model/pane/tabs'

const shell = (id: string): PaneTab => ({ kind: 'terminal', id })
const keys = (pane: Pane) => allTabs(pane).map(tabKey)
const paneWith = (...tabs: PaneTab[]) => tabs.reduce(withTab, emptyPane)

describe('tabs', () => {
  it('opens at the end, and shows the one that’s there instead of a second', () => {
    const pane = paneWith({ kind: 'browser' }, shell('1'), shell('2'), fileTab('/work/spec.md'))
    expect(keys(pane)).toEqual(['space', 'browser', 'terminal:1', 'terminal:2', 'file::/work/spec.md'])
    const again = withTab(pane, { kind: 'browser' })
    expect(keys(again)).toEqual(keys(pane))
    expect(chosenTab(again)).toEqual({ kind: 'browser' })
    expect(chosenTab(withTab(pane, { kind: 'space' }))).toEqual({ kind: 'space' })
  })

  it('tells apart the same path of two Bots', () => {
    expect(tabKey(fileTab('/a.md', 'forge'))).not.toBe(tabKey(fileTab('/a.md')))
  })

  it('doesn’t say whose something is in its own Bot’s pane', () => {
    const forge = { kind: 'agent', id: 'forge', profile: 'forge' } as unknown as Contact
    const room = { kind: 'room', id: 'crew' } as unknown as Contact
    expect([artifactIn(forge, 'forge', 'board'), widgetIn(forge, 'forge', '/a.html'), widgetIn(forge, null, '/a.html'), fileIn(forge, fileTab('/a.md', 'forge'))].map(tabKey)).toEqual(['artifact::board', 'widget::/a.html', 'widget::/a.html', 'file::/a.md'])
    expect([artifactIn(room, 'forge', 'board'), widgetIn(room, 'forge', '/a.html'), widgetIn(forge, 'atlas', '/a.html')].map(tabKey)).toEqual(['artifact:forge:board', 'widget:forge:/a.html', 'widget:atlas:/a.html'])
  })

  it('closes to the tab on its right, else its left, else Space', () => {
    const pane = paneWith(shell('1'), shell('2'), shell('3'))
    expect(chosenTab(withoutTab({ ...pane, chosen: 'terminal:2' }, 'terminal:2'))).toEqual(shell('3'))
    expect(chosenTab(withoutTab(pane, 'terminal:3'))).toEqual(shell('2'))
    expect(chosenTab(withoutTab(paneWith(shell('1')), 'terminal:1'))).toEqual({ kind: 'space' })
    // Closing another leaves the one in view.
    expect(chosenTab(withoutTab(pane, 'terminal:1'))).toEqual(shell('3'))
    // Space stays.
    expect(withoutTab(pane, 'space')).toBe(pane)
  })

  it('moves among the tabs after Space, and no further', () => {
    const pane = paneWith(shell('1'), shell('2'), shell('3'))
    expect(keys(withTabAt(pane, 'terminal:3', 0))).toEqual(['space', 'terminal:3', 'terminal:1', 'terminal:2'])
    expect(keys(withTabAt(pane, 'terminal:1', 9))).toEqual(['space', 'terminal:2', 'terminal:3', 'terminal:1'])
    expect(withTabAt(pane, 'space', 2)).toBe(pane)
  })

  it('steps round from the last to the first', () => {
    const pane = paneWith(shell('1'), shell('2'))
    expect(steppedTab(pane, 1)).toEqual({ kind: 'space' })
    expect(steppedTab({ ...pane, chosen: 'space' }, -1)).toEqual(shell('2'))
    expect(steppedTab(emptyPane, 1)).toEqual({ kind: 'space' })
  })

  it('goes into an address and back', () => {
    const tabs: PaneTab[] = [{ kind: 'space' }, { kind: 'profile', page: '' }, { kind: 'browser' }, { kind: 'computer' }, { kind: 'commands' }, shell('a:b'), { kind: 'sideChat', id: 'side:local-1' }, fileTab('/a b/c:d.md'), fileTab('/x.md', 'forge'), widgetTab('/a b/c:d.html'), widgetTab('/x.html', 'forge'), artifactTab('launch-board'), artifactTab('launch-board', 'forge'), { kind: 'roomFile', id: 'att_1', name: 'a:b.png' }]
    for (const tab of tabs) expect(tabOfKey(tabKey(tab)), tabKey(tab)).toEqual(tab)
    for (const key of ['', 'terminal', 'terminal:', 'file:', 'file:x', 'file::', 'widget:', 'widget::', 'room-file:a', 'other:1']) expect(tabOfKey(key), key).toBeNull()
  })

  it('reads what was kept, and leaves out what it doesn’t know', () => {
    const pane = paneWith(shell('1'), fileTab('/a.md'))
    expect(paneFrom(JSON.parse(JSON.stringify({ ...pane, isOpen: true })))).toEqual({ ...pane, isOpen: true })
    expect(paneFrom({ isOpen: true, chosen: 'poster:1', tabs: [{ kind: 'poster', id: '1' }, { kind: 'artifact', id: 'Not An ID' }, { kind: 'terminal' }, { kind: 'browser' }, { kind: 'browser' }, { kind: 'space' }] })).toEqual({ isOpen: true, chosen: 'space', tabs: [{ kind: 'browser' }] })
    expect(paneFrom('x')).toBeNull()
  })
})

describe('a tab its Bot added', () => {
  const board = artifactTab('launch-board')
  const key = tabKey(board)

  it('waits at the end with a dot until it’s in view', () => {
    const quiet = withQuietTab(paneWith(shell('1')), board)
    expect([keys(quiet), quiet.chosen, quiet.unseen]).toEqual([['space', 'terminal:1', key], 'terminal:1', [key]])
    expect(withoutSeen({ ...quiet, isOpen: true }).unseen).toEqual([key])
    expect(withoutSeen({ ...withTab(quiet, board), isOpen: true })).not.toHaveProperty('unseen')
    // Chosen in a pane that's shut, it hasn't been seen.
    expect(withoutSeen(withTab(quiet, board)).unseen).toEqual([key])
    expect(withoutSeen(withoutTab(quiet, key))).not.toHaveProperty('unseen')
  })

  it('has none when you’re looking at it, and another when it’s opened again', () => {
    const open = { ...paneWith(board), isOpen: true }
    expect(withQuietTab(open, board)).toBe(open)
    expect(withQuietTab({ ...open, chosen: 'space' }, board)).toEqual({ ...open, chosen: 'space', unseen: [key] })
  })
})

describe('Panes', () => {
  function kept(): PaneStore & { saved: Map<string, unknown> } {
    const saved = new Map<string, unknown>()
    return { saved, load: (id) => saved.get(id) ?? null, save: (id, panes) => void (panes ? saved.set(id, JSON.parse(JSON.stringify(panes))) : saved.delete(id)) }
  }
  function made(store = kept()) {
    const panes = new Panes(store)
    panes.load('gw')
    return { panes, store }
  }

  it('gives each chat its own, back after a restart', () => {
    const { panes, store } = made()
    panes.open('forge', fileTab('/a.md'))
    panes.open('atlas', { kind: 'browser' })
    panes.setOpen('atlas', false)
    const next = made(store).panes
    expect(next.shows('forge', 'file')).toBe(true)
    expect(next.of('atlas')).toEqual({ isOpen: false, chosen: 'browser', tabs: [{ kind: 'browser' }] })
    expect(next.of('scribe')).toEqual(emptyPane)
  })

  it('keeps one profile, at the page asked for', () => {
    const { panes } = made()
    panes.open('forge', { kind: 'profile', page: '' })
    panes.open('forge', { kind: 'profile', page: 'routines' })
    expect(panes.of('forge').tabs).toEqual([{ kind: 'profile', page: 'routines' }])
  })

  it('shows the last shell with Terminal’s key, and puts the pane away with it', () => {
    const { panes } = made()
    panes.toggleTerminal('forge')
    const [first] = panes.of('forge').tabs
    expect(first.kind).toBe('terminal')
    panes.open('forge', { kind: 'space' })
    panes.toggleTerminal('forge')
    expect(panes.of('forge').tabs).toEqual([first])
    panes.toggleTerminal('forge')
    expect(panes.of('forge').isOpen).toBe(false)
  })

  it('says a tab closed, but not one taken to a window of its own', () => {
    const { panes } = made()
    const closed: string[] = []
    panes.onClose((contact, tab) => closed.push(`${contact} ${tabKey(tab)}`))
    for (const id of ['1', '2', '3']) panes.open('forge', shell(id))
    expect(panes.take('forge', 'terminal:2')).toEqual(shell('2'))
    expect(closed).toEqual([])
    panes.closeOthers('forge', 'terminal:3')
    expect(closed).toEqual(['forge terminal:1'])
  })

  it('comes into view for its Bot without the keys, or waits with a dot, back after a restart', () => {
    const { panes, store } = made()
    panes.show('forge', artifactTab('launch-board'))
    expect([panes.shows('forge', 'artifact'), panes.takeAsked('forge', 'artifact::launch-board')]).toEqual([true, false])
    panes.addQuietly('forge', artifactTab('signups'))
    expect(made(store).panes.of('forge').unseen).toEqual(['artifact::signups'])
    panes.step('forge', 1)
    expect(panes.of('forge').unseen).toBeUndefined()
  })

  it('opens at the tab that waits, as its button’s dot says, and as you left it after', () => {
    const { panes } = made()
    panes.open('forge', shell('1'))
    panes.addQuietly('forge', artifactTab('signups'))
    panes.setOpen('forge', true)
    expect(panes.of('forge').chosen).toBe('terminal:1')
    panes.setOpen('forge', false)
    panes.setOpen('forge', true)
    expect([panes.of('forge').chosen, panes.of('forge').unseen]).toEqual(['artifact::signups', undefined])
    panes.step('forge', -1)
    panes.setOpen('forge', false)
    panes.setOpen('forge', true)
    expect(panes.of('forge').chosen).toBe('terminal:1')
  })

  it('closes the others but for those that stay', () => {
    const { panes } = made()
    for (const id of ['1', '2', '3']) panes.open('forge', shell(id))
    panes.closeOthers('forge', 'terminal:3', (tab) => tabKey(tab) === 'terminal:1')
    expect(panes.of('forge').tabs).toEqual([shell('1'), shell('3')])
  })

  it('gives the keys only to a tab you just asked for', () => {
    const { panes } = made()
    panes.open('forge', shell('1'))
    expect(panes.takeAsked('forge', 'terminal:1')).toBe(true)
    expect(panes.takeAsked('forge', 'terminal:1')).toBe(false)
  })

  it('follows a Bot renamed, and forgets one that’s gone', () => {
    const { panes, store } = made()
    panes.open('forge', { kind: 'browser' })
    panes.renameAgent('forge', 'smith')
    expect(panes.shows('smith', 'browser')).toBe(true)
    panes.forget('smith')
    expect(store.saved.size).toBe(0)
  })
})
