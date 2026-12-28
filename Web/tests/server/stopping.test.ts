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

/** How long it took to end, or `null` after `within`. */
function ended(options: Awaited<ReturnType<typeof serving>> & { isDesktop: boolean; saved?: Promise<void> }, within: number): Promise<number | null> {
  const from = performance.now()
  return new Promise((resolve) => {
    setTimeout(() => resolve(null), within)
    void stopServer({ ...options, store: { saved: () => options.saved ?? Promise.resolve() }, exit: () => resolve(performance.now() - from) })
  })
}

it('ends at once in the app, though a socket is open', async () => {
  expect(await ended({ ...(await serving()), isDesktop: true }, 400)).toBeLessThan(100)
})

it('lets a sign-in being saved finish first, within reason', async () => {
  const saving = new Promise<void>((resolve) => setTimeout(resolve, 120))
  const took = await ended({ ...(await serving()), isDesktop: true, saved: saving }, 400)
  expect(took).toBeGreaterThan(110)
  expect(await ended({ ...(await serving()), isDesktop: true, saved: new Promise(() => undefined) }, 900)).toBeLessThan(700)
})

it('says goodbye on its own server, and waits for the answer', async () => {
  expect(await ended({ ...(await serving()), isDesktop: false }, 300)).toBeNull()
})
