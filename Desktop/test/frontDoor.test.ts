import assert from 'node:assert/strict'
import { createServer, type IncomingMessage, type Server } from 'node:http'
import { type AddressInfo } from 'node:net'
import { after, before, describe, it } from 'node:test'
import { WebSocket, WebSocketServer } from 'ws'
import { type FrontDoor, openFrontDoor } from '../src/frontDoor.js'
import { pageAddress, recentPages } from '../src/pageAddress.js'

const secret = 'usualbot_desktop=s3cret'

/** A server that says its name and what it was sent, on HTTP and on sockets. */
async function echo(name: string) {
  const seen: IncomingMessage[] = []
  const server = createServer((request, response) => {
    seen.push(request)
    let body = ''
    request.on('data', (chunk: Buffer) => (body += chunk.toString()))
    request.on('end', () => response.writeHead(200, { 'content-type': 'text/plain' }).end(`${name} ${request.method} ${request.url} ${body}`))
  })
  const sockets = new WebSocketServer({ noServer: true })
  server.on('upgrade', (request: IncomingMessage, socket, head) => {
    seen.push(request)
    if (request.url === '/api/refused') return socket.end('HTTP/1.1 403 Forbidden\r\ncontent-length: 0\r\n\r\n')
    sockets.handleUpgrade(request, socket, head, (client) => client.on('message', (data) => client.send(`${name} heard ${(data as Buffer).toString()}`)))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return { server, seen, origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}` }
}

function say(url: string, text: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url, { headers: { cookie: secret } })
    socket.on('open', () => socket.send(text))
    socket.on('message', (data) => {
      resolve((data as Buffer).toString())
      socket.close()
    })
    socket.on('error', reject)
  })
}

const stop = (server: Server) => {
  server.closeAllConnections()
  server.close()
}

describe('the front door', () => {
  let api: Awaited<ReturnType<typeof echo>>
  let page: Awaited<ReturnType<typeof echo>>
  let door: FrontDoor
  before(async () => {
    api = await echo('app')
    page = await echo('page')
    door = await openFrontDoor({ api: api.origin, page: null })
  })
  after(() => {
    door.close()
    stop(api.server)
    stop(page.server)
  })
  const get = async (path: string, init?: RequestInit) => (await fetch(door.origin + path, { headers: { cookie: secret, connection: 'close' }, ...init })).text()

  it('takes everything from the app until told otherwise', async () => {
    door.page = null
    assert.equal(await get('/'), 'app GET / ')
    assert.equal(await get('/api/app'), 'app GET /api/app ')
  })

  it('takes the screens from another server, and the API still from the app', async () => {
    door.page = page.origin
    assert.equal(await get('/src/main.tsx?t=1'), 'page GET /src/main.tsx?t=1 ')
    assert.equal(await get('/api/gateways', { method: 'POST', body: 'hello' }), 'app POST /api/gateways hello')
    // Only `/api/` itself: a screen's file may start with the same letters.
    assert.equal(await get('/apiary.js'), 'page GET /apiary.js ')
  })

  it('gives the secret to the app and never to the other server', async () => {
    door.page = page.origin
    api.seen.length = page.seen.length = 0
    await get('/')
    await get('/api/app')
    await say(`${door.origin.replace('http', 'ws')}/hot`, 'x')
    assert.equal(api.seen[0]!.headers.cookie, secret)
    assert.equal(api.seen[0]!.headers.host, `127.0.0.1:${door.port}`)
    assert.deepEqual(page.seen.map((request) => [request.headers.cookie, request.headers.host]), Array(2).fill([undefined, new URL(page.origin).host]))
  })

  it('passes sockets to the same places', async () => {
    door.page = page.origin
    const base = door.origin.replace('http', 'ws')
    assert.equal(await say(`${base}/`, 'change'), 'page heard change')
    assert.equal(await say(`${base}/api/gateways/a/ws`, 'hello'), 'app heard hello')
    await assert.rejects(say(`${base}/api/refused`, 'hello'), /403/)
  })

  it('hands on the start of an answer that breaks off, so it isn’t taken for no answer', async () => {
    const breaks = createServer((_request, response) => {
      response.writeHead(200, { 'content-length': 100 }).flushHeaders()
      setTimeout(() => response.destroy(), 20)
    })
    await new Promise<void>((resolve) => breaks.listen(0, '127.0.0.1', resolve))
    const other = await openFrontDoor({ api: `http://127.0.0.1:${(breaks.address() as AddressInfo).port}`, page: null })
    const answer = await fetch(`${other.origin}/api/app`)
    assert.equal(answer.status, 200)
    await assert.rejects(answer.text())
    other.close()
    stop(breaks)
  })

  it('says so when the other server is down', async () => {
    door.page = 'http://127.0.0.1:9'
    const answer = await fetch(door.origin)
    assert.equal(answer.status, 502)
    assert.match(await answer.text(), /Nothing answers at http:\/\/127\.0\.0\.1:9.*Load Screens From/s)
  })

  it('keeps its port between launches, and takes another when it’s in use', async () => {
    const second = await openFrontDoor({ api: api.origin, page: null, port: door.port })
    assert.notEqual(second.port, door.port)
    const { port } = second
    second.close()
    const third = await openFrontDoor({ api: api.origin, page: null, port })
    assert.equal(third.port, port)
    third.close()
  })
})

describe('where screens may come from', () => {
  it('takes this Mac, the local network and Tailscale', () => {
    assert.equal(pageAddress(' 127.0.0.1:5173 '), 'http://127.0.0.1:5173')
    assert.equal(pageAddress('localhost:5174/a?b#c'), 'http://localhost:5174')
    assert.equal(pageAddress('http://192.168.1.20:5173'), 'http://192.168.1.20:5173')
    assert.equal(pageAddress('100.101.102.103:5173'), 'http://100.101.102.103:5173')
    assert.equal(pageAddress('https://mac.example.ts.net'), 'https://mac.example.ts.net')
    assert.equal(pageAddress('http://[::1]:5173'), 'http://[::1]:5173')
  })

  it('refuses anywhere else, as the page gets the signed-in gateways', () => {
    for (const address of ['', 'nonsense here', 'https://hermes.example.com', 'http://8.8.8.8', '100.128.0.1', 'file:///etc/passwd', 'http://me:pass@127.0.0.1', 'http://ts.net.example.com', 'http://127.0.0.1.example.com'])
      assert.equal(pageAddress(address), null, address)
  })

  it('offers the last five again, newest first', () => {
    assert.deepEqual(recentPages('c', ['a', 'c', 'b']), ['c', 'a', 'b'])
    assert.equal(recentPages('z', ['a', 'b', 'c', 'd', 'e']).length, 5)
  })
})
