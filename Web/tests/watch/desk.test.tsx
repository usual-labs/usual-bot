// @vitest-environment jsdom
import '../page/browser'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { createDemoApp } from '@/demo'
import { withClips } from '@/features/trials/clips'
import { type FromMain, openDesk } from '@/features/trials/desk'
import { runMainDesk, savedRuns } from '@/features/trials/mainDesk'
import { cycled, QuickPanel } from '@/features/trials/QuickPanel'
import { resultsText } from '@/features/trials/results'
import { deliverShared } from '@/features/trials/sharedDelivery'
import { TrialsWindow } from '@/features/trials/TrialsWindow'
import type { AppModel } from '@/model/AppModel'
import { Observable } from '@/model/observable'
import { AppProvider } from '@/model/react'
import { sidebarWaitingRows } from '@/model/sidebar/waiting'
import { macTrials } from '@/model/watch/macTrials'
import { noMeasures } from '@/model/watch/trials'
import type { AppInfo } from '@shared/api'
import type { DesktopAsk, DesktopGlance, DesktopGrab, DesktopIncoming, DesktopRoster, DesktopTrials } from '@shared/desktopTrials'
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
    onAsk: on('ask'),
    answerAsk: (_id: string, answer: unknown) => void did.push(['answerAsk', answer]),
    onPanel: on('panel'),
    onUpdate: on('update'),
    ...Object.fromEntries(['writeRuns', 'setRunning', 'setGlance', 'setRoster', 'setPictures', 'setTalking', 'open', 'closePanel', 'sizePanel', 'panelDrawn', 'showLog'].map((name) => [name, (value: unknown) => did.push([name, value])]))
  } as unknown as DesktopTrials
  return { bridge, did, last: (name: string) => did.findLast(([what]) => what === name)?.[1], fire: (name: string, value?: unknown) => handlers[name]?.(value as never) }
}

const cleanups: Array<() => void> = []
afterEach(() => {
  cleanups.splice(0).forEach((clean) => clean())
  document.body.innerHTML = ''
  window.localStorage.clear()
})

const idle = (app: AppModel) =>
  app.active!.orderedContacts.find((contact) => {
    const thread = contact.kind === 'agent' ? app.active!.thread(contact) : null
    return thread?.canSend && !thread.state.isRunning && thread.queue.length === 0 && !thread.questionTheBoxAnswers
  })!

function startDesk(choose: (item: unknown, problem?: string) => void = () => undefined) {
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

/** Lets the page draw between looks: inside one `act` it would draw only at the end. */
async function drawn(condition: () => boolean, what: string) {
  for (let look = 0; look < 400 && !condition(); look++) await act(() => new Promise((resolve) => setTimeout(resolve, 5)))
  if (!condition()) throw new Error(`Timed out waiting for ${what}`)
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
    desk.say({ to: 'main', do: 'send', id: 'm1', bot: bot.id, text: 'Hello from the panel', files: [] })
    await until(() => said(heard, 'answer') !== undefined, 'it to be sent')
    expect(said(heard, 'sending')).toMatchObject({ id: 'm1', sending: { state: 'sent' } })
    expect(said(heard, 'answer')!.answer).toMatchObject({ bot: bot.id, path: `/g/${app.active!.id}/c/${encodeURIComponent(bot.id)}` })
    expect(words()).toContain('Hello from the panel')
  })

  it('has you choose who a share is for, and brings the window forward', () => {
    const chosen: unknown[] = []
    const { fire, did } = startDesk((item, problem) => chosen.push([item, problem]))
    const item: DesktopIncoming = { text: 'A page', files: [{ name: 'a.txt', data: new Uint8Array([1]) }], to: null }
    fire('incoming', item)
    expect(chosen).toMatchObject([[{ text: 'A page', files: [{ name: 'a.txt' }] }, undefined]])
    expect(did.some(([what]) => what === 'open')).toBe(true)
    fire('incoming', { ...item, to: { chat: 'scout', name: 'Scout', gateway: 'demo-home' } })
    expect(chosen[1]).toMatchObject([{}, 'Scout isn’t on this gateway, so it wasn’t sent. Pick a chat for it.'])
  })

  it('sends a share to the chat picked in the Share menu, with the app where it is', async () => {
    const { fire, did, app } = startDesk()
    const bot = idle(app)
    fire('incoming', { text: 'A page', files: [], to: { chat: bot.id, name: bot.name, gateway: 'demo-work' } })
    await until(() => app.active!.thread(bot).state.items.some(({ content }) => content.kind === 'user' && content.text === 'A page'), 'the share')
    expect(did.some(([what]) => what === 'open')).toBe(false)
    // Behind its reply now, and never an answer to a question.
    fire('incoming', { text: 'Another', files: [], to: { chat: bot.id, name: bot.name, gateway: 'demo-work' } })
    await until(() => app.active!.thread(bot).queue.some(({ text }) => text === 'Another'), 'the next share')
  })

  it('leaves a share in the message box when it can’t go', async () => {
    const { app } = startDesk()
    const opened: string[] = []
    const files = [{ name: 'a.txt', data: new Uint8Array([1]) }]
    await deliverShared({ text: 'A page', files, to: { chat: 'room:launch', name: 'Launch crew', gateway: 'demo-work' } }, { app, choose: () => undefined, open: (path) => opened.push(path) }, '/', 0)
    expect(app.active!.drafts.text('room:launch')).toBe('A page')
    expect(opened).toEqual(['/g/demo-work/r/launch'])
  })

  it('tells the extensions who there is, the ones you message most first', async () => {
    const { last, app } = startDesk()
    const bot = idle(app)
    await until(() => last('setRoster') !== undefined, 'the list')
    const roster = last('setRoster') as DesktopRoster
    expect(roster).toMatchObject({ signedIn: true, gateway: 'demo-work', gatewayName: 'Work' })
    expect(roster.chats.map(({ id }) => id)).toEqual(app.active!.orderedContacts.map(({ id }) => id))
    expect(roster.chats.every(({ tint }) => /^#[0-9a-f]{6}$/.test(tint))).toBe(true)
    app.active!.thread(bot).send('Hello')
    await until(() => (last('setRoster') as DesktopRoster).often[0] === bot.id, 'the Bot to come first')
  })

  it('answers Shortcuts, in words to show', async () => {
    const { fire, last, app, did } = startDesk()
    const bot = idle(app)
    const ask = async (more: Partial<DesktopAsk>) => {
      const before = did.length
      fire('ask', { id: 'a1', do: 'message', gateway: null, chat: bot.id, text: 'Hello', routine: '', until: Date.now() + 10_000, ...more })
      await until(() => did.slice(before).some(([what]) => what === 'answerAsk'), 'an answer')
      return last('answerAsk')
    }
    expect(await ask({})).toEqual({ words: `Sent to ${bot.name}.` })
    expect(await ask({ gateway: 'demo-home', chat: 'scout' })).toEqual({ problem: 'That’s on your other gateway, Home. Switch to it, then try again. Nothing was sent.' })
    expect(await ask({ do: 'open' })).toEqual({ words: '' })
    expect(last('open')).toBe(`/g/demo-work/c/${bot.id}`)
    expect(await ask({ do: 'call', chat: 'room:launch' })).toEqual({ problem: 'Launch crew is a room. Choose a Bot for this.' })
    expect(await ask({ do: 'routines' })).toMatchObject({ routines: expect.arrayContaining([expect.objectContaining({ botName: expect.any(String) })]) })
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
  async function openPanel(more: Partial<DesktopTrials> = {}) {
    const main = startDesk()
    const { bridge, did, fire } = fakeBridge('quick')
    Object.assign(bridge, more)
    const host = document.body.appendChild(document.createElement('div'))
    const root = createRoot(host)
    cleanups.push(() => act(() => root.unmount()))
    await act(async () =>
      root.render(
        <TooltipProvider>
          <AppProvider app={new NoApp() as unknown as AppModel}>
            <QuickPanel bridge={bridge} />
          </AppProvider>
        </TooltipProvider>
      )
    )
    await drawn(() => host.querySelectorAll('input[type=radio]').length > 1, 'the Bots')
    await act(async () => fire('panel', { front: 'Safari', key: '⌥Space' }))
    const box = host.querySelector('textarea')!
    const type = (text: string) =>
      act(async () => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(box, text)
        box.dispatchEvent(new Event('input', { bubbles: true }))
      })
    const press = (key: string, with_: KeyboardEventInit = {}) => act(async () => void box.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...with_ })))
    const click = (label: string) => act(async () => [...host.querySelectorAll('button')].find((button) => (button.getAttribute('aria-label') ?? button.textContent ?? '').startsWith(label))!.click())
    const shows = (words: string) => drawn(() => host.textContent!.includes(words), words)
    return { ...main, host, box, type, press, click, shows, asked: did, open: () => act(async () => fire('panel', { front: 'Safari', key: '⌥Space' })) }
  }

  it('picks a Bot with Tab, sends on Return, goes on in the conversation, and closes on Esc', async () => {
    const { app, host, box, type, press, asked, open } = await openPanel()
    const contacts = app.active!.orderedContacts
    const free = contacts.findIndex((contact) => contact.id === 'tutor')
    const first = contacts[free]
    expect(box.placeholder).toBe(`Message ${contacts[0].name}`)
    await press('Tab', { shiftKey: true })
    expect(box.placeholder).toBe(`Message ${contacts.at(-1)!.name}`)
    for (let step = 0; step <= free; step++) await press('Tab')
    expect(box.placeholder).toBe(`Message ${first.name}`)
    await type('What’s next?')
    await press('Enter')
    await drawn(() => host.querySelector(`section[aria-label="${first.name}’s reply"]`)?.textContent?.includes('What’s next?') ?? false, 'the conversation')
    expect(box.value).toBe('')
    expect(host.querySelector('input[type=radio]')).toBeNull()
    await press('Enter', { metaKey: true })
    expect(asked.findLast(([what]) => what === 'open')?.[1]).toBe(`/g/${app.active!.id}/c/${encodeURIComponent(first.id)}`)
    await press('Escape')
    expect(asked.some(([what]) => what === 'closePanel')).toBe(true)
    // Opened while it answers, it goes on; after that it's a new message, to whoever you wrote to last.
    await open()
    expect(host.querySelector('input[type=radio]')).toBeNull()
    await act(async () => app.active!.thread(first).stop())
    await drawn(() => !app.active!.thread(first).state.isRunning, 'the reply to end')
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
    await open()
    expect(host.querySelectorAll('input[type=radio]').length).toBeGreaterThan(1)
    expect(host.querySelector<HTMLInputElement>('input:checked')!.value).toBe(first.id)
  })

  it('does what its key hints say, and hears Esc and your words when nothing there has the keyboard', async () => {
    const { host, box, click, asked } = await openPanel()
    const closed = () => asked.filter(([what]) => what === 'closePanel').length
    await click('esc')
    expect(closed()).toBe(1)
    const first = box.placeholder
    await click('⇥')
    expect(box.placeholder).not.toBe(first)
    // A click on a hint doesn't take the keyboard from the box.
    const hint = [...host.querySelectorAll('button')].find((button) => button.textContent?.startsWith('esc'))!
    expect(hint.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))).toBe(false)
    box.blur()
    expect(document.activeElement).toBe(document.body)
    const press = (key: string) => act(async () => void document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })))
    await press('h')
    expect(document.activeElement).toBe(box)
    box.blur()
    await press('Escape')
    expect(closed()).toBe(2)
  })

  it('asks for its height again when its window is left shorter than the card', async () => {
    const { host, asked: did } = await openPanel()
    const card = host.querySelector('main')!.parentElement!
    card.getBoundingClientRect = () => ({ height: 275.4 }) as DOMRect
    const heights = () => did.filter(([what]) => what === 'sizePanel').map(([, height]) => height)
    const resize = (height: number) => {
      window.innerHeight = height
      window.dispatchEvent(new Event('resize'))
    }
    const before = heights().length
    const height = window.innerHeight
    cleanups.push(() => void (window.innerHeight = height))
    resize(276)
    expect(heights()).toHaveLength(before)
    resize(234)
    expect(heights().slice(before)).toEqual([276])
  })

  it('answers what waits on you there', async () => {
    const { app, host, click } = await openPanel()
    const { length } = sidebarWaitingRows(app.active!, false)
    expect(host.querySelectorAll('section[aria-label="Waiting on you"] li')).toHaveLength(length)
    await click('Allow Once')
    await drawn(() => host.querySelectorAll('section[aria-label="Waiting on you"] li').length === length - 1, 'the row to go')
    expect(sidebarWaitingRows(app.active!, false)).toHaveLength(length - 1)
  })

  it('adds an area of the screen, shows it, and says why macOS is about to ask', async () => {
    const grabs: DesktopGrab[] = [{ kind: 'needs', permission: 'screenRecording', asked: false }, { kind: 'picture', png: new Uint8Array([1]), app: null }, { kind: 'cancelled' }, { kind: 'failed', why: 'nothing', app: 'Safari' }]
    const kinds: string[] = []
    const { host, press, click, shows } = await openPanel({ grab: async (what) => (kinds.push(what), grabs.shift()!), allow: async () => true })
    const grab = (code: string) => press('', { code, altKey: true, metaKey: true })
    await grab('Digit2')
    await shows('macOS will ask to let Usual Bot record the screen.')
    await click('Continue')
    await shows('Screen area')
    await click('Picture of a screen area')
    await shows('Sent only with your message, to your gateway.')
    await click('Remove')
    expect(host.textContent).not.toContain('Screen area')
    await grab('Digit2')
    expect(host.querySelector('[role=status]')).toBeNull()
    await grab('Digit3')
    await shows('Couldn’t read a selection in Safari.')
    expect(kinds).toEqual(['area', 'area', 'area', 'text'])
  })

  it('goes round the Bots both ways', () => {
    expect(cycled(['a', 'b', 'c'], 'c', 1)).toBe('a')
    expect(cycled(['a', 'b', 'c'], 'a', -1)).toBe('c')
    expect(cycled([], undefined, 1)).toBeNull()
  })

  it('quotes selected text above the message and names pictures by their app', () => {
    const data = new Blob(['x'])
    const { text, pictures } = withClips(' What does this mean? ', [
      { id: '1', app: 'Safari', kind: 'text', text: 'First\n\nThird\n' },
      { id: '2', app: 'A/B', kind: 'picture', data },
      { id: '3', app: 'A/B', kind: 'picture', data },
      { id: '4', app: null, kind: 'picture', data }
    ])
    expect(text).toBe('Selected in Safari:\n> First\n>\n> Third\n\nWhat does this mean?')
    expect(pictures.map(({ name }) => name)).toEqual(['A-B window.png', 'A-B window 2.png', 'Screen area.png'])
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
