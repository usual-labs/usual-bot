/**
 * A shell shown in a window of its own. Each window is a page with its own models, and a shell ends with
 * the socket it came on, so the main window goes on running it and passes its output and your typing
 * between the two. Moving a terminal to a window or back leaves what runs in it alone.
 *
 * With no main window to ask, or one on another gateway, the window opens a shell itself (`findShell`).
 */
import type { AppModel } from '@/model/AppModel'
import { browserChannel, type PageChannel } from '@/model/gateway/otherPages'
import { Observable } from '@/model/observable'
import { mediaHub } from '@/model/screen/mediaHub'
import { type ShellModel, ShellOutput, type TerminalAvailability, type TerminalConnection, type TerminalListener, type TerminalPlace } from '@/model/terminal/botTerminal'

/** Which shell: a tab of a Bot's, on a gateway. */
export interface ShellName {
  gatewayId: string
  contactId: string
  id: string
}

type FromWindow =
  | { is: 'show' }
  | { is: 'start' }
  | { is: 'typed'; text: string }
  | { is: 'size'; columns: number; rows: number }
  /** The window goes away. `ends`: it closed, so the shell does too; it's off when the tab moved back. */
  | { is: 'leave'; ends: boolean }

type FromMain =
  | { is: 'state'; availability: TerminalAvailability; connection: TerminalConnection; place: TerminalPlace | null }
  | { is: 'output'; bytes: Uint8Array }
  | { is: 'reset' }
  /** The main window went to another gateway, which ended it. */
  | { is: 'gone' }

type Message = { shell: string } & ({ to: 'main'; said: FromWindow } | { to: 'window'; said: FromMain })

const channelName = 'usualbot.shells'
/** The main window answers at once; without one the window opens its own shell. */
const answerMs = 1_000
/** A window reloaded is back within this, and finds its shell still running. */
const reloadMs = 5_000

const nameKey = (name: ShellName) => JSON.stringify([name.gatewayId, name.contactId, name.id])

function nameOf(key: string): ShellName {
  const [gatewayId, contactId, id] = JSON.parse(key) as [string, string, string]
  return { gatewayId, contactId, id }
}

/** The main window's part: runs the shells that windows of their own show. Returns the way to stop. */
export function hostShells(app: AppModel, channel: PageChannel | null = browserChannel(channelName)): () => void {
  if (!channel) return () => undefined
  const shown = new Map<string, { shell: ShellModel; stop: () => void }>()
  const ending = new Map<string, ReturnType<typeof setTimeout>>()
  const hub = mediaHub(app)
  const say = (shell: string, said: FromMain) => channel.say({ shell, to: 'window', said } satisfies Message)

  const letGo = (key: string) => {
    shown.get(key)?.stop()
    shown.delete(key)
  }

  function show(key: string): ShellModel | null {
    const name = nameOf(key)
    const gateway = app.active
    const contact = gateway?.id === name.gatewayId ? gateway.contact(name.contactId) : null
    if (!gateway || !contact) return null
    const shell = hub.terminal(gateway, contact, name.id)
    if (shown.get(key)?.shell === shell) return shell
    letGo(key)
    const tell = () => {
      // Another gateway took over, and the hub stopped its shells.
      if (app.active !== gateway) {
        letGo(key)
        return say(key, { is: 'gone' })
      }
      say(key, { is: 'state', availability: shell.availability, connection: shell.connection, place: shell.place })
    }
    tell()
    say(key, { is: 'reset' })
    const stops = [shell.attach({ output: (bytes) => say(key, { is: 'output', bytes }), reset: () => say(key, { is: 'reset' }) }), shell.subscribe(tell)]
    shown.set(key, { shell, stop: () => stops.forEach((stop) => stop()) })
    void shell.refresh()
    return shell
  }

  channel.onHeard((heard) => {
    const message = heard as Message
    if (message.to !== 'main') return
    const { shell: key, said } = message
    switch (said.is) {
      case 'show':
        clearTimeout(ending.get(key))
        ending.delete(key)
        // Again for a window that reloaded.
        letGo(key)
        if (!show(key)) say(key, { is: 'gone' })
        return
      case 'leave':
        letGo(key)
        if (said.ends) {
          ending.set(
            key,
            setTimeout(() => {
              ending.delete(key)
              const name = nameOf(key)
              if (app.active?.id === name.gatewayId) hub.endTerminal(name.contactId, name.id)
            }, reloadMs)
          )
        }
        return
      default: {
        const shell = show(key)
        if (!shell) return say(key, { is: 'gone' })
        if (said.is === 'start') shell.start()
        else if (said.is === 'typed') shell.send(said.text)
        else shell.resize(said.columns, said.rows)
      }
    }
  })
  return () => {
    for (const timer of ending.values()) clearTimeout(timer)
    for (const key of [...shown.keys()]) letGo(key)
    channel.close()
  }
}

/** A shell the main window runs, as this window shows it. */
export class RelayedShell extends Observable implements Pick<ShellModel, keyof ShellModel> {
  availability: TerminalAvailability = { kind: 'unknown' }
  connection: TerminalConnection = { kind: 'idle' }
  place: TerminalPlace | null = null
  /** The main window can't run it any more. */
  isGone = false
  private readonly output = new ShellOutput()
  private readonly key: string

  constructor(
    name: ShellName,
    private readonly channel: PageChannel
  ) {
    super()
    this.key = nameKey(name)
  }

  /** What the main window says. `true` when it's about this shell. */
  heard(message: unknown): boolean {
    const { to, shell, said } = message as Message
    if (to !== 'window' || shell !== this.key) return false
    if (said.is === 'output') this.output.add(said.bytes)
    else if (said.is === 'reset') this.output.clear()
    else {
      if (said.is === 'gone') this.isGone = true
      else ({ availability: this.availability, connection: this.connection, place: this.place } = said)
      this.changed()
    }
    return true
  }

  get text(): string {
    return this.output.text
  }

  show() {
    this.say({ is: 'show' })
  }

  /** The main window asks the gateway. */
  async refresh() {}

  start() {
    this.say({ is: 'start' })
  }

  send(text: string) {
    this.say({ is: 'typed', text })
  }

  resize(columns: number, rows: number) {
    this.say({ is: 'size', columns, rows })
  }

  attach(listener: TerminalListener): () => void {
    return this.output.attach(listener)
  }

  leave(ends: boolean) {
    this.say({ is: 'leave', ends })
  }

  private say(said: FromWindow) {
    this.channel.say({ shell: this.key, to: 'main', said } satisfies Message)
  }
}

/** Asks the main window for a shell. `null` when nobody runs it for us. */
export function findShell(name: ShellName, channel: PageChannel | null = browserChannel(channelName), wait = answerMs): Promise<RelayedShell | null> {
  if (!channel) return Promise.resolve(null)
  const shell = new RelayedShell(name, channel)
  return new Promise((resolve) => {
    const giveUp = setTimeout(() => {
      channel.close()
      resolve(null)
    }, wait)
    channel.onHeard((message) => {
      if (!shell.heard(message)) return
      clearTimeout(giveUp)
      resolve(shell.isGone ? null : shell)
    })
    shell.show()
  })
}
