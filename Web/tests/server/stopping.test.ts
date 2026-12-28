/** How the server stops: at once inside Usual Bot Desktop, which holds everything until it has. */
import { createServer } from 'node:http'
import { type AddressInfo, connect, type Socket } from 'node:net'
import { afterEach, expect, it } from 'vitest'
import { WebSocketServer } from 'ws'
import { stopServer } from '../../server/stopping'

const ends: Array<() => void> = []
afterEach(() => ends.splice(0).forEach((end) => end()))

/** A server with one socket open whose other side never answers, as while the app waits for it. */
async function serving() {
  const server = createServer()
  const sockets = new WebSocketServer({ noServer: true })
  server.on('upgrade', (request, socket, head) => sockets.handleUpgrade(request, socket as Socket, head, () => undefined))
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const silent = connect((server.address() as AddressInfo).port, '127.0.0.1')
  silent.write('GET / HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n')
  await new Promise((resolve) => silent.once('data', resolve))
  ends.push(() => {
    silent.destroy()
    sockets.clients.forEach((client) => client.terminate())
    server.close()
  })
  return { server, sockets }
}

/** Whether it ended before a timer of `within` ms. In that order, not by the clock: a busy machine is late with both. */
function ended(options: Awaited<ReturnType<typeof serving>> & { isDesktop: boolean; saved?: Promise<void> }, within: number): Promise<boolean> {
  return new Promise((resolve) => {
    setTimeout(() => resolve(false), within)
    void stopServer({ ...options, store: { saved: () => options.saved ?? Promise.resolve() }, exit: () => resolve(true) })
  })
}

it('ends at once in the app, though a socket is open', async () => {
  expect(await ended({ ...(await serving()), isDesktop: true }, 0)).toBe(true)
})

it('lets a sign-in being saved finish first, within reason', async () => {
  const open = await serving()
  let isSaved = false
  const saving = new Promise<void>((resolve) => setTimeout(() => resolve(void (isSaved = true)), 120))
  expect(await ended({ ...open, isDesktop: true, saved: saving }, 400)).toBe(true)
  expect(isSaved).toBe(true)
  expect(await ended({ ...(await serving()), isDesktop: true, saved: new Promise(() => undefined) }, 700)).toBe(true)
})

it('says goodbye on its own server, and waits for the answer', async () => {
  expect(await ended({ ...(await serving()), isDesktop: false }, 300)).toBe(false)
})
