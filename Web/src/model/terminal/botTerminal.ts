import type { GatewayHTTP } from '@/gateway/http'
import { GatewayHTTPFailure } from '@/gateway/http'
import { describeError } from '@/gateway/errors'
import { Observable } from '@/model/observable'
import { UsualPlugin } from '@/model/plugin'
import { messageBytes, relayPath, RelayClose, type SocketFactory, type SocketLike } from '@/model/screen/socket'

/**
 * A shell on the gateway host, as the Bot's user, in the Bot's working folder: the `usual-bot`
 * plugin's `/terminal` socket, through our server's relay with a single-use ticket. Only for a Bot
 * whose commands run on the host (`terminal.backend: local`); a sandboxed one's shell would be
 * somewhere else than its commands.
 *
 * Every message is binary and starts with a tag byte: `0` and bytes (the shell's output; your
 * typing), or `1` and a JSON object (`ready` and `exit` from the plugin; `resize` from here).
 *
 * The Mac hands the bytes to xterm.js, which draws the shell, answers its questions (cursor position)
 * and marks pastes. So this keeps the output as it came, for a view that opens later to replay.
 */
export type TerminalAvailability =
  | { kind: 'unknown' }
  | { kind: 'available' }
  /** The gateway's plugin has no shell: missing, or older than 0.10.0. */
  | { kind: 'noPlugin' }
  /** The Bot runs its commands in a sandbox (`docker`, `ssh`, `modal` …), not on the host. */
  | { kind: 'sandboxed'; backend: string }

export type TerminalConnection =
  | { kind: 'idle' }
  | { kind: 'connecting' }
  | { kind: 'live' }
  /** The shell exited (`exit`, or the plugin stopped it). */
  | { kind: 'ended'; code: number | null }
  | { kind: 'failed'; message: string }

/** Where the shell runs, as the plugin said. */
export interface TerminalPlace {
  user: string | null
  host: string | null
  folder: string | null
}

export interface TerminalListener {
  /** New output, in order. */
  output(bytes: Uint8Array): void
  /** A new shell: start from a clear screen. */
  reset(): void
}

export const TerminalTag = { output: 0, control: 1 } as const

/** A message for the plugin: the tag, then the bytes. */
export function terminalFrame(tag: number, body: Uint8Array | string): Uint8Array {
  const bytes = typeof body === 'string' ? new TextEncoder().encode(body) : body
  const frame = new Uint8Array(bytes.length + 1)
  frame[0] = tag
  frame.set(bytes, 1)
  return frame
}

export type TerminalMessage =
  | { kind: 'output'; bytes: Uint8Array }
  | { kind: 'control'; type: string; code: number | null; user: string | null; host: string | null; cwd: string | null }

/** What the plugin sent, or `null` for nothing this understands. */
export function readTerminalMessage(message: Uint8Array): TerminalMessage | null {
  if (message.length === 0) return null
  const body = message.subarray(1)
  if (message[0] === TerminalTag.output) return { kind: 'output', bytes: body }
  if (message[0] !== TerminalTag.control) return null
  try {
    const json = JSON.parse(new TextDecoder().decode(body)) as Record<string, unknown>
    if (typeof json.type !== 'string') return null
    const text = (value: unknown) => (typeof value === 'string' ? value : null)
    return {
      kind: 'control',
      type: json.type,
      code: typeof json.code === 'number' ? json.code : null,
      user: text(json.user),
      host: text(json.host),
      cwd: text(json.cwd)
    }
  } catch {
    return null
  }
}

/** About this much output is kept, oldest dropped first. */
const keptBytes = 512 * 1024

/** What a shell printed, kept for a view opening later, and passed on to the ones that show it. */
export class ShellOutput {
  private kept: Uint8Array[] = []
  private size = 0
  private readonly viewers = new Set<TerminalListener>()

  add(bytes: Uint8Array) {
    const copy = bytes.slice()
    this.kept.push(copy)
    this.size += copy.length
    while (this.size > keptBytes && this.kept.length > 1) this.size -= this.kept.shift()!.length
    for (const viewer of this.viewers) viewer.output(copy)
  }

  clear() {
    this.kept = []
    this.size = 0
    for (const viewer of this.viewers) viewer.reset()
  }

  /** The output so far, then what follows. */
  attach(viewer: TerminalListener): () => void {
    for (const bytes of this.kept) viewer.output(bytes)
    this.viewers.add(viewer)
    return () => void this.viewers.delete(viewer)
  }

  get text(): string {
    const decoder = new TextDecoder()
    return this.kept.map((bytes) => decoder.decode(bytes, { stream: true })).join('')
  }
}

/** What shows a shell needs of it: `BotTerminal` here, or one the main window runs (`terminalRelay.ts`). */
export type ShellModel = Observable & Pick<BotTerminal, 'availability' | 'connection' | 'place' | 'text' | 'refresh' | 'start' | 'attach' | 'send' | 'resize'>

export interface BotTerminalOptions {
  gatewayId: string
  http: () => GatewayHTTP | null
  makeSocket: SocketFactory
  isDemo?: boolean
}

export class BotTerminal extends Observable {
  availability: TerminalAvailability = { kind: 'unknown' }
  connection: TerminalConnection = { kind: 'idle' }
  place: TerminalPlace | null = null
  columns = 80
  rows = 24

  private socket: SocketLike | null = null
  private staleTickets = 0
  private readonly output = new ShellOutput()
  private readonly options: BotTerminalOptions
  private demoLine = ''

  constructor(
    readonly profile: string,
    options: BotTerminalOptions
  ) {
    super()
    this.options = options
    if (options.isDemo) this.showDemo()
  }

  get isDemo() {
    return this.options.isDemo === true
  }

  // MARK: - Status

  /** Asks the plugin whether this Bot has a shell to open. */
  async refresh() {
    const http = this.options.http()
    if (this.isDemo || !http) return
    try {
      const status = await http<{ available?: boolean; backend?: string; user?: string; host?: string; cwd?: string }>(
        `${UsualPlugin.path}/terminal/status?bot=${encodeURIComponent(this.profile)}`
      )
      this.availability = status.available === true ? { kind: 'available' } : { kind: 'sandboxed', backend: status.backend ?? 'sandbox' }
      if (!this.place) this.place = { user: status.user ?? null, host: status.host ?? null, folder: status.cwd ?? null }
      this.changed()
    } catch (error) {
      if (error instanceof GatewayHTTPFailure && error.status === 404) {
        this.availability = { kind: 'noPlugin' }
        this.changed()
      }
    }
  }

  // MARK: - The shell

  /** Opens a shell, unless one is open or opening. A new one starts with a clear screen. */
  start() {
    if (this.isDemo) return
    if (this.connection.kind === 'connecting' || this.connection.kind === 'live') return
    this.open()
  }

  private open() {
    this.stopStream()
    this.output.clear()
    this.connection = { kind: 'connecting' }
    const socket = this.options.makeSocket(
      relayPath(this.options.gatewayId, {
        path: `${UsualPlugin.path}/terminal`,
        auth: 'ticket',
        query: { bot: this.profile, cols: this.columns, rows: this.rows }
      })
    )
    socket.binaryType = 'arraybuffer'
    this.socket = socket
    socket.onmessage = (event) => {
      if (this.socket !== socket) return
      const bytes = messageBytes(event.data)
      if (bytes) this.read(bytes)
    }
    socket.onclose = (event) => {
      if (this.socket !== socket) return
      this.socket = null
      this.ended(event.code, event.reason)
    }
    this.changed()
  }

  /** Closes the shell; the plugin stops what runs in it. */
  stop() {
    if (this.isDemo) return
    this.stopStream()
    this.connection = { kind: 'idle' }
    this.changed()
  }

  private stopStream() {
    const socket = this.socket
    this.socket = null
    if (socket && socket.readyState <= 1) socket.close(RelayClose.normal)
  }

  /** What you typed, as the bytes a terminal sends (xterm.js makes them, pastes marked as the shell asked). */
  send(text: string) {
    if (this.isDemo) return this.demoType(text)
    if (this.connection.kind !== 'live') return
    this.write(terminalFrame(TerminalTag.output, text))
  }

  /** The view's size in characters. The shell is told, so it wraps where the view does. */
  resize(columns: number, rows: number) {
    if (columns === this.columns && rows === this.rows) return
    this.columns = columns
    this.rows = rows
    if (this.connection.kind === 'live') this.sendSize()
  }

  private sendSize() {
    this.write(terminalFrame(TerminalTag.control, JSON.stringify({ type: 'resize', cols: this.columns, rows: this.rows })))
  }

  /** Writes go out in order: a WebSocket keeps the order it was given. */
  private write(frame: Uint8Array) {
    if (this.socket?.readyState === 1) this.socket.send(frame)
  }

  /** @internal What the plugin sent; the socket's messages come here. */
  read(message: Uint8Array) {
    const read = readTerminalMessage(message)
    if (!read) return
    if (read.kind === 'output') {
      this.keep(read.bytes)
      if (this.connection.kind === 'connecting') {
        this.connection = { kind: 'live' }
        this.changed()
      }
      return
    }
    switch (read.type) {
      case 'ready':
        this.staleTickets = 0
        this.connection = { kind: 'live' }
        this.place = { user: read.user, host: read.host, folder: read.cwd }
        this.sendSize()
        this.changed()
        break
      case 'exit':
        this.connection = { kind: 'ended', code: read.code }
        this.stopStream()
        this.changed()
        break
    }
  }

  private keep(bytes: Uint8Array) {
    this.output.add(bytes)
  }

  /** The output so far, for a view that opens now; then `listener` hears what follows. */
  attach(listener: TerminalListener): () => void {
    return this.output.attach(listener)
  }

  /** Everything the shell printed and is still kept, as text (Copy All). */
  get text(): string {
    return this.output.text
  }

  private ended(code: number, reason: string) {
    if (this.connection.kind === 'ended' || this.connection.kind === 'idle') return
    if (code === RelayClose.signedOut && this.staleTickets < 2) {
      // The ticket was spent or went stale on the way: one more try with a fresh one.
      this.staleTickets++
      this.open()
      return
    }
    this.connection = { kind: 'failed', message: terminalCloseWords(code, reason) }
    this.changed()
  }

  // MARK: - Demo

  static readonly demoPrompt = '\u001b[32matlas\u001b[0m \u001b[34m~/work\u001b[0m $ '

  /** The demo's shell: a made-up session, and nothing you type runs. */
  private showDemo() {
    this.availability = { kind: 'available' }
    this.connection = { kind: 'live' }
    this.place = { user: this.profile, host: 'hermes.example.com', folder: '~/work' }
    const prompt = BotTerminal.demoPrompt
    this.keep(
      new TextEncoder().encode(
        prompt +
          'ls docs/search\r\n' +
          'index-nightly.sh  \u001b[33mturbopuffer-trial.md\u001b[0m  fallback.md\r\n' +
          prompt +
          'git log --oneline -2\r\n' +
          '\u001b[33ma91c2e0\u001b[0m Add Turbopuffer trial plan\r\n' +
          '\u001b[33m7f03b1d\u001b[0m Keep current search as fallback\r\n' +
          prompt
      )
    )
  }

  /** Echoes what you type, and answers every line with what the demo is. */
  private demoType(text: string) {
    const out: string[] = []
    for (const character of text) {
      if (character === '\r') {
        const line = this.demoLine.trim()
        this.demoLine = ''
        const answer = line ? 'This is the demo, so nothing runs. Sign in to your gateway to use a real shell.\r\n' : ''
        out.push('\r\n' + answer + BotTerminal.demoPrompt)
      } else if (character === '\u007f') {
        if (!this.demoLine) continue
        this.demoLine = this.demoLine.slice(0, -1)
        out.push('\b \b')
      } else if (character === '\u0003') {
        this.demoLine = ''
        out.push('^C\r\n' + BotTerminal.demoPrompt)
      } else if (character.codePointAt(0)! >= 0x20 && character !== '\u007f') {
        this.demoLine += character
        out.push(character)
      }
    }
    if (out.length) this.keep(new TextEncoder().encode(out.join('')))
  }
}

/** Why the shell's socket closed, in words. */
export function terminalCloseWords(code: number, reason: string): string {
  switch (code) {
    case RelayClose.signedOut:
      return 'The gateway refused the shell’s connection.'
    case 4404:
      return 'This Bot isn’t on the gateway anymore.'
    case 4409:
      return 'This Bot runs its commands in a sandbox, so there’s no shell to open.'
    case RelayClose.unreachable:
      return /unreachable/i.test(reason)
        ? 'Lost the connection to the gateway. What ran in the shell was stopped.'
        : describeError(reason || 'Lost the connection to the shell. What ran in it was stopped.')
    default:
      return 'Lost the connection to the shell. What ran in it was stopped.'
  }
}

/** `user@host:~/folder`, as a prompt shows where it is; the home folder by its usual names, shortened. */
export function describePlace(place: TerminalPlace): string {
  const who = [place.user, place.host].filter(Boolean).join('@')
  let folder = place.folder
  if (folder && place.user) {
    const home = [`/home/${place.user}`, `/Users/${place.user}`].find((home) => folder === home || folder!.startsWith(home + '/'))
    if (home) folder = '~' + folder.slice(home.length)
  }
  return [who || null, folder].filter(Boolean).join(':')
}
