// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { createDemoApp } from '@/demo'
import { withClips } from '@/features/trials/clips'
import { type FromMain, openDesk } from '@/features/trials/desk'
import { runMainDesk, savedRuns } from '@/features/trials/mainDesk'
import { QuickPanel, replyStatus } from '@/features/trials/QuickPanel'
import { resultsText } from '@/features/trials/results'
import { TrialsWindow } from '@/features/trials/TrialsWindow'
import type { AppModel } from '@/model/AppModel'
import { Observable } from '@/model/observable'
import { AppProvider } from '@/model/react'
import { sidebarWaitingRows } from '@/model/sidebar/waiting'
import { macTrials } from '@/model/watch/macTrials'
import { noMeasures } from '@/model/watch/trials'
import type { AppInfo } from '@shared/api'
import type { DesktopGlance, DesktopIncoming, DesktopTrials } from '@shared/desktopTrials'
import { until } from '../chat/gateway'

class NoApp extends Observable {
  readonly active = null
}

const info = { demo: true, gateways: [], build: { version: '1.0', build: 1 } } as unknown as AppInfo

/** The app's side of the bridge, with what the page asked of it. */
function fakeBridge(window: DesktopTrials['window'] = 'main') {
  const did: Array<[string, unknown?]> = []
  const handlers: Record<string, (value?: never) => void> = {}
  const on = (name: string) => (handler: (value: never) => void) => {
    handlers[name] = handler as never
    return () => void delete handlers[name]
  }
  const bridge = {
    window,
    readRuns: async () => null,
    extras: async () => ({ packaged: false, opensAtLogin: false, loginNeedsApproval: false, extensions: [], shared: false }),
    update: async () => ({ state: 'off', why: 'notPackaged' }),
    chooseTalkKey: async () => 'watching',
    onMark: on('mark'),
    onOpen: on('open'),
    onIncoming: on('incoming'),
    onTalk: on('talk'),
    onAnswer: on('answer'),
    onPanel: on('panel'),
    onUpdate: on('update'),
    ...Object.fromEntries(['writeRuns', 'setRunning', 'setGlance', 'setTalking', 'open', 'closePanel', 'sizePanel', 'panelDrawn', 'showLog'].map((name) => [name, (value: unknown) => did.push([name, value])]))
  } as unknown as DesktopTrials
  return { bridge, did, last: (name: string) => did.findLast(([what]) => what === name)?.[1], fire: (name: string, value?: unknown) => handlers[name]?.(value as never) }
}

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  window.matchMedia ??= (() => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined })) as never
})

const cleanups: Array<() => void> = []
afterEach(() => {
  cleanups.splice(0).forEach((clean) => clean())
  document.body.innerHTML = ''
  window.localStorage.clear()
})

function startDesk(choose: (item: unknown) => void = () => undefined) {
  const app = createDemoApp(info, new URLSearchParams())
  app.start()
  const fake = fakeBridge()
  const heard: FromMain[] = []
  const paths: string[] = []
  const stop = runMainDesk({ bridge: fake.bridge, app, navigate: (path) => paths.push(path), choose })
  const desk = openDesk('others', (message) => heard.push(message))
  cleanups.push(() => {
    desk.close()
    stop()
    app.stop()
  })
  return { app, ...fake, desk, heard, paths }
}

const said = <Is extends FromMain['is']>(heard: FromMain[], is: Is) => heard.findLast((message) => message.is === is) as Extract<FromMain, { is: Is }> | undefined

describe('the main window’s side', () => {
  it('tells a new panel what the Bots are, and the menu bar what they do', async () => {
    const { desk, heard, last, app } = startDesk()
    desk.say({ to: 'main', do: 'hello' })
    await until(() => said(heard, 'panel') !== undefined, 'the panel’s Bots')
    const { panel } = said(heard, 'panel')!
    expect(panel.signedIn).toBe(true)
    expect(panel.bots.map((bot) => bot.id)).toEqual(app.active!.orderedContacts.map((contact) => contact.id))
    const glance = last('setGlance') as DesktopGlance
    expect(glance.online).toBe(true)
    expect(glance.waiting.every((row) => row.path.startsWith('/g/'))).toBe(true)
  })

  it('sends the panel’s message into that Bot’s chat', async () => {
    const { desk, heard, app } = startDesk()
    const bot = app.active!.orderedContacts.find((contact) => contact.kind === 'agent')!
    const thread = app.active!.thread(bot)
    const words = () => [...thread.state.items.map((item) => ('text' in item.content ? item.content.text : '')), ...thread.queue.map((item) => item.text)]
    expect(words()).not.toContain('Hello from the panel')
    desk.say({ to: 'main', do: 'send', id: 'm1', bot: bot.id, text: 'Hello from the panel', pictures: [] })
    await until(() => said(heard, 'reply')?.reply.state === 'done', 'it to be sent')
    expect(said(heard, 'reply')).toMatchObject({ id: 'm1', path: `/g/${app.active!.id}/c/${encodeURIComponent(bot.id)}` })
    expect(words()).toContain('Hello from the panel')
  })

  it('says so when the Bot is gone', async () => {
    const { desk, heard } = startDesk()
    desk.say({ to: 'main', do: 'send', id: 'm2', bot: 'nobody', text: 'Hello', pictures: [] })
    await until(() => said(heard, 'reply') !== undefined)
    expect(said(heard, 'reply')!.reply).toEqual({ state: 'failed', words: 'That Bot isn’t here any more. Pick another.' })
  })

  it('has you choose who a share is for, and brings the window forward', () => {
    const chosen: unknown[] = []
    const { fire, did } = startDesk((item) => chosen.push(item))
    const item: DesktopIncoming = { from: 'share', text: 'A page', files: [{ name: 'a.txt', data: new Uint8Array([1]) }], bot: null }
    fire('incoming', item)
    expect(chosen).toMatchObject([{ text: 'A page', files: [{ name: 'a.txt' }] }])
    expect(did.some(([what]) => what === 'open')).toBe(true)
    fire('incoming', { ...item, from: 'shortcut', bot: 'No such Bot' })
    expect(chosen).toHaveLength(2)
  })
})

describe('the Trials window', () => {
  it('starts a trial, marks a moment and ends it, with the record in the main window', async () => {
    const main = startDesk()
    const { bridge } = fakeBridge('trials')
    const host = document.body.appendChild(document.createElement('div'))
    const root = createRoot(host)
    cleanups.push(() => act(() => root.unmount()))
    await act(async () => root.render(<TrialsWindow bridge={bridge} />))
    const press = (label: string | RegExp) => {
      const button = [...host.querySelectorAll('button')].find((candidate) => (candidate.getAttribute('aria-label') ?? candidate.textContent ?? '').match(label))
      if (!button) throw new Error(`No button ${label}`)
      return act(async () => button.click())
    }
    const shows = (words: string) => act(() => until(() => host.textContent!.includes(words), words))
    for (const trial of macTrials) expect(host.textContent).toContain(trial.title)
    await shows('Not run yet')
    await act(() => until(() => !host.querySelector<HTMLButtonElement>('button[aria-label^="Start trial 3,"]')!.disabled, 'the record'))
    await press(/^Start trial 3,/)
    await shows('Running: 3. A normal day')
    expect(main.last('setRunning')).toEqual({ number: 3, title: 'A normal day in Electron' })
    // ⌃⌥⌘M, then the button.
    main.fire('mark')
    await press('Mark This Moment')
    await shows('2 moments marked')
    await press(/^Done$/)
    await press('Felt Wrong')
    await shows('Felt wrong')
    expect(main.last('setRunning')).toBeNull()
    expect(savedRuns(main.last('writeRuns') as string)).toMatchObject([{ trial: 'day', verdict: 'wrong', measures: { marks: 2 } }])
  })
})

describe('the ⌥Space panel', () => {
  it('shows the Bots, sends on Return and closes on Esc', async () => {
    startDesk()
    const { bridge, did, fire } = fakeBridge('quick')
    const host = document.body.appendChild(document.createElement('div'))
    const root = createRoot(host)
    cleanups.push(() => act(() => root.unmount()))
    await act(async () => root.render(<AppProvider app={new NoApp() as unknown as AppModel}><QuickPanel bridge={bridge} /></AppProvider>))
    await act(() => until(() => host.querySelectorAll('input[type=radio]').length > 1, 'the Bots'))
    await act(async () => fire('panel', { front: 'Safari', key: '⌥Space' }))
    expect(host.textContent).toContain('Add what’s selected in Safari')
    const box = host.querySelector('textarea')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(box, 'What’s next?')
      box.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => void box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })))
    expect(box.value).toBe('')
    await act(() => until(() => host.querySelector('section[aria-label$="reply"]') !== null, 'the reply'))
    await act(async () => void box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })))
    expect(did.some(([what]) => what === 'closePanel')).toBe(true)
  })

  it('quotes selected text above the message and names pictures by their app', () => {
    const data = new Blob(['x'])
    const { text, pictures } = withClips(' What does this mean? ', [
      { id: '1', app: 'Safari', kind: 'text', text: 'First\n\nThird\n' },
      { id: '2', app: 'A/B', kind: 'picture', data },
      { id: '3', app: 'A/B', kind: 'picture', data }
    ])
    expect(text).toBe('Selected in Safari:\n> First\n>\n> Third\n\nWhat does this mean?')
    expect(pictures.map(({ name }) => name)).toEqual(['A-B window.png', 'A-B window 2.png'])
  })

  it('has words for each step', () => {
    expect(replyStatus('Juno', { state: 'waiting' })).toBe('Sent. Juno is working…')
    expect(replyStatus('Juno', { state: 'needsYou' })).toBe('Juno needs an answer from you. Open the chat to give it.')
  })
})

describe('the record', () => {
  it('copies as text, a trial that never ran with what it waits for', () => {
    const run = { key: 'k', trial: 'calls', started: 0, ended: 125_000, verdict: 'right' as const, note: 'Loud', measures: { ...noMeasures(), soundRestarts: 1 } }
    const text = resultsText(macTrials, [run], '1.2.3')
    expect(text).toMatch(/^Usual Bot Desktop 1\.2\.3 trials\n\nTrial 3: A normal day in Electron\nNot run\n/)
    expect(text).toMatch(/Trial 11: Calls and dictation on the Mac\nFelt right, .+, for 2 min\n- Sound restarted 1×\nNote: Loud/)
  })

  it('survives a file cut short', () => {
    expect(savedRuns('[{"key":"a"')).toEqual([])
    expect(savedRuns('[null, {"key":"a","trial":"day","started":5}]')).toMatchObject([{ key: 'a', ended: null, measures: { hangs: 0 } }])
  })

  it('has the plan’s numbers, in plain words', () => {
    expect(macTrials.map((trial) => trial.number)).toEqual([3, 10, 11, 12, 13, 14])
    for (const trial of macTrials) for (const words of [trial.title, trial.passes, trial.waitsFor ?? '', ...trial.steps]) expect(words).not.toMatch(/['"—]/)
  })
})

describe('what waits, answered from the menu bar', () => {
  it('goes to the Bot that asked, once', async () => {
    const { app, last, fire } = startDesk()
    const waiting = () => (last('setGlance') as DesktopGlance).waiting
    const approval = waiting().find((row) => row.action === 'approve')!
    expect(approval.detail).toBeTruthy()
    const { length } = sidebarWaitingRows(app.active!, false)
    fire('answer', { id: approval.id, choice: 'deny' })
    await until(() => waiting().every((row) => row.id !== approval.id), 'the row to go')
    expect(sidebarWaitingRows(app.active!, false)).toHaveLength(length - 1)
    // Pressed again in a menu that was already open.
    fire('answer', { id: approval.id, choice: 'once' })
    expect(sidebarWaitingRows(app.active!, false)).toHaveLength(length - 1)
  })
})
