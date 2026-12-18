import { describe, expect, it } from 'vitest'
import { BotTerminal, describePlace, readTerminalMessage, terminalFrame, TerminalTag } from '@/model/terminal/botTerminal'
import { fakeHTTP } from './fakes'
import { socketFactory } from './fakeSocket'

const control = (json: object) => terminalFrame(TerminalTag.control, JSON.stringify(json))
const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes)

function makeTerminal(routes: Record<string, (body: unknown) => unknown> = {}) {
  const sockets = socketFactory()
  const http = fakeHTTP(routes)
  const terminal = new BotTerminal('forge', { gatewayId: 'gw', http: () => http, makeSocket: sockets })
  return { terminal, sockets, http }
}

describe('terminal framing', () => {
  it('tags output 0 and control 1', () => {
    expect(Array.from(terminalFrame(TerminalTag.output, 'ls\r'))).toEqual([0, 108, 115, 13])
    const frame = control({ type: 'resize', cols: 100, rows: 30 })
    expect(frame[0]).toBe(1)
    expect(JSON.parse(text(frame.subarray(1)))).toEqual({ type: 'resize', cols: 100, rows: 30 })
  })

  it('reads output, ready and exit, and ignores what it doesn’t know', () => {
    expect(readTerminalMessage(terminalFrame(0, 'hi'))).toEqual({ kind: 'output', bytes: new TextEncoder().encode('hi') })
    expect(readTerminalMessage(control({ type: 'ready', user: 'hermes', host: 'box', cwd: '/home/hermes' }))).toMatchObject({ kind: 'control', type: 'ready', user: 'hermes', host: 'box', cwd: '/home/hermes' })
    expect(readTerminalMessage(control({ type: 'exit', code: 2 }))).toMatchObject({ type: 'exit', code: 2 })
    expect(readTerminalMessage(new Uint8Array([7, 1]))).toBeNull()
    expect(readTerminalMessage(new Uint8Array([1, 123]))).toBeNull()
    expect(readTerminalMessage(new Uint8Array())).toBeNull()
  })

  it('shortens the home folder as a prompt does', () => {
    expect(describePlace({ user: 'hermes', host: 'box', folder: '/home/hermes/work' })).toBe('hermes@box:~/work')
    expect(describePlace({ user: null, host: null, folder: '/srv' })).toBe('/srv')
  })
})

describe('BotTerminal', () => {
  it('learns whether the Bot has a shell from the plugin', async () => {
    const { terminal } = makeTerminal({ 'GET /api/plugins/usual-bot/terminal/status?bot=forge': () => ({ available: true, user: 'hermes', host: 'box', cwd: '/home/hermes' }) })
    await terminal.refresh()
    expect(terminal.availability).toEqual({ kind: 'available' })
    expect(terminal.place).toEqual({ user: 'hermes', host: 'box', folder: '/home/hermes' })

    const sandboxed = makeTerminal({ 'GET /api/plugins/usual-bot/terminal/status?bot=forge': () => ({ available: false, backend: 'docker' }) })
    await sandboxed.terminal.refresh()
    expect(sandboxed.terminal.availability).toEqual({ kind: 'sandboxed', backend: 'docker' })

    const old = makeTerminal()
    await old.terminal.refresh()
    expect(old.terminal.availability).toEqual({ kind: 'noPlugin' })
  })

  it('opens through the relay with a ticket, goes live on ready, and sends keys and its size', () => {
    const { terminal, sockets } = makeTerminal()
    terminal.resize(120, 40)
    terminal.start()
    const socket = sockets.last
    expect(socket.path.startsWith('/api/gateways/gw/socket?')).toBe(true)
    expect(socket.query.get('path')).toBe('/api/plugins/usual-bot/terminal')
    expect(socket.query.get('auth')).toBe('ticket')
    expect(socket.query.get('bot')).toBe('forge')
    expect(socket.query.get('cols')).toBe('120')
    expect(terminal.connection.kind).toBe('connecting')
    socket.open()
    socket.receive(control({ type: 'ready', user: 'hermes', host: 'box', cwd: '/tmp' }))
    expect(terminal.connection.kind).toBe('live')
    expect(terminal.place?.folder).toBe('/tmp')
    const size = socket.sent.at(-1) as Uint8Array
    expect(size[0]).toBe(1)
    expect(JSON.parse(text(size.subarray(1)))).toEqual({ type: 'resize', cols: 120, rows: 40 })
    terminal.send('echo hello\r')
    const typed = socket.sent.at(-1) as Uint8Array
    expect(typed[0]).toBe(0)
    expect(text(typed.subarray(1))).toBe('echo hello\r')
  })

  it('keeps the output for a view that opens later, then streams what follows', () => {
    const { terminal, sockets } = makeTerminal()
    terminal.start()
    sockets.last.open()
    sockets.last.receive(terminalFrame(0, 'hello\r\n'))
    const seen: string[] = []
    const detach = terminal.attach({ output: (bytes) => seen.push(text(bytes)), reset: () => seen.push('<reset>') })
    sockets.last.receive(terminalFrame(0, '$ '))
    expect(seen).toEqual(['hello\r\n', '$ '])
    expect(terminal.text).toBe('hello\r\n$ ')
    detach()
    sockets.last.receive(terminalFrame(0, 'more'))
    expect(seen).toHaveLength(2)
  })

  it('ends with the exit code, and a new shell starts clear', () => {
    const { terminal, sockets } = makeTerminal()
    terminal.start()
    sockets.last.open()
    sockets.last.receive(terminalFrame(0, 'bye'))
    const resets: number[] = []
    terminal.attach({ output: () => undefined, reset: () => resets.push(1) })
    sockets.last.receive(control({ type: 'exit', code: 0 }))
    expect(terminal.connection).toEqual({ kind: 'ended', code: 0 })
    terminal.start()
    expect(resets).toHaveLength(1)
    expect(terminal.text).toBe('')
    expect(sockets.sockets).toHaveLength(2)
  })

  it('tries twice more with a fresh ticket when the gateway refuses one, then says so', () => {
    const { terminal, sockets } = makeTerminal()
    terminal.start()
    sockets.last.closeFromServer(4401)
    sockets.last.closeFromServer(4401)
    expect(terminal.connection.kind).toBe('connecting')
    sockets.last.closeFromServer(4401)
    expect(sockets.sockets).toHaveLength(3)
    expect(terminal.connection).toEqual({ kind: 'failed', message: 'The gateway refused the shell’s connection.' })
  })
})
