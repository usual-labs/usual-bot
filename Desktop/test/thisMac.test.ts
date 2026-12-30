import assert from 'node:assert/strict'
import { createServer, type Server } from 'node:http'
import { type AddressInfo } from 'node:net'
import { after, describe, it } from 'node:test'
import { hermesHere, macName } from '../src/thisMac.js'

/** Made-up servers on ports the system picks: never the ports a real Hermes uses. */
const servers: Server[] = []
const asked: string[] = []

async function serve(body: string | null, status = 200, headers: Record<string, string> = {}): Promise<number> {
  const server = createServer((request, response) => {
    asked.push(`${request.method} ${request.url}`)
    if (body !== null) response.writeHead(status, { 'content-type': 'application/json', ...headers }).end(body)
  })
  servers.push(server)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return (server.address() as AddressInfo).port
}

const status = (more: object) => JSON.stringify({ version: '0.23.6', auth_required: true, auth_flows: ['password', 'native_pkce'], ...more })

describe('the Hermes on this Mac', () => {
  after(() => {
    for (const server of servers) {
      server.closeAllConnections()
      server.close()
    }
  })

  it('answers with its address and version, from its public status alone', async () => {
    const port = await serve(status({}))
    asked.length = 0
    assert.deepEqual(await hermesHere([port]), { address: `http://127.0.0.1:${port}`, version: '0.23.6', signInRequired: true, canSignIn: true })
    assert.deepEqual(asked, ['GET /api/status'])
  })

  it('is the one that offers a sign-in, whichever port it’s on', async () => {
    const without = await serve(status({ version: '0.23.3', auth_required: false, auth_flows: [] }))
    const with_ = await serve(status({}))
    assert.equal((await hermesHere([without, with_]))?.address, `http://127.0.0.1:${with_}`)
    // Alone, it's still there: the page says what to turn on.
    assert.deepEqual(await hermesHere([without]), { address: `http://127.0.0.1:${without}`, version: '0.23.3', signInRequired: false, canSignIn: false })
  })

  it('isn’t another program’s server, one that says nothing, or one that sends you elsewhere', async () => {
    const other = await serve('{"ok":true}')
    const page = await serve('<html></html>')
    const missing = await serve(status({}), 404)
    const elsewhere = await serve('', 302, { location: 'http://127.0.0.1:1/' })
    const silent = await serve(null)
    assert.equal(await hermesHere([other, page, missing, elsewhere, silent], 200), null)
  })

  it('is nothing where nothing listens', async () => {
    const port = await serve(status({}))
    const server = servers.pop()!
    await new Promise((resolve) => {
      server.close(resolve)
      server.closeAllConnections()
    })
    assert.equal(await hermesHere([port]), null)
  })
})

describe('this Mac’s name', { skip: process.platform !== 'darwin' }, () => {
  it('comes from System Settings', async () => {
    assert.ok((await macName())?.trim())
  })
})
