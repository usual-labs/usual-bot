/** A gateway's compressed answers through our server (server/app.ts). Hermes sends none itself; what someone put on or before it may. */
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { serve, type ServerType } from '@hono/node-server'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { createApp } from '../../server/app'
import { StateStore } from '../../server/state'

const page = JSON.stringify({ page: '<p>Signups are up 34% — “mostly” from yesterday’s post.</p>\n'.repeat(2_000) })
let dir: string
let gateway: Server
let ours: ServerType
let asked: string | undefined

const portOf = (server: { address(): unknown }) => (server.address() as AddressInfo).port
const listening = (server: Server) => new Promise<void>((done) => server.listen(0, '127.0.0.1', done))

beforeEach(async () => {
  gateway = createServer((request, response) => {
    asked = request.headers['accept-encoding'] as string | undefined
    const isPacked = request.url === '/api/packed'
    const body = isPacked ? gzipSync(page) : Buffer.from(page)
    response.writeHead(200, { 'content-type': 'application/json', 'content-length': body.length, ...(isPacked && { 'content-encoding': 'gzip' }) }).end(body)
  })
  await listening(gateway)
  dir = await mkdtemp(join(tmpdir(), 'usualbot-packed-'))
  const tokens = { accessToken: 'a', refreshToken: 'r', expiresAt: Date.now() / 1000 + 3_600, provider: 'basic', userId: 'me' }
  await writeFile(join(dir, 'state.json'), JSON.stringify({ version: 1, gateways: [{ id: 'gw', name: 'Home', address: `http://127.0.0.1:${portOf(gateway)}`, tokens }] }))
  ours = await new Promise((done) => {
    const server = serve({ fetch: createApp(new StateStore(dir)).app.fetch, port: 0, hostname: '127.0.0.1' }, () => done(server))
  })
})
afterEach(async () => {
  ours.close()
  gateway.close()
  await rm(dir, { recursive: true, force: true })
})

const get = (path: string) => fetch(`http://127.0.0.1:${portOf(ours)}/api/gateways/gw/http${path}`, { headers: { 'accept-encoding': 'gzip, deflate, br, zstd, new' } })

it('hands on a compressed answer whole, without the length it had when packed', async () => {
  const answer = await get('/api/packed')
  expect(await answer.text()).toBe(page)
  expect(answer.headers.get('content-length')).toBeNull()
})

it('keeps the length of one that came as it is, for a download’s progress', async () => {
  const answer = await get('/api/plain')
  expect(answer.headers.get('content-length')).toBe(String(Buffer.byteLength(page)))
  expect(await answer.text()).toBe(page)
})

it('asks only for what this server unpacks, not for what the page’s browser does', async () => {
  await get('/api/plain')
  expect(asked).toContain('gzip')
  expect(asked).not.toContain('new')
})
