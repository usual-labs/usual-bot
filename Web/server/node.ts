import { readFile } from 'node:fs/promises'
import type { IncomingMessage } from 'node:http'
import type { Duplex } from 'node:stream'
import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { WebSocketServer } from 'ws'
import { createApp } from './app.js'
import { config } from './config.js'
import { carriesSecret, desktopCodec, isDesktop, reportListening } from './desktop.js'
import { GatewayError } from './gateway.js'
import { relay } from './relay.js'
import { closeReason, gatewayPathAllowed, refusal } from './security.js'
import { StateStore } from './state.js'

/** The Node entry point: the Docker image runs this. Static files, the API and the socket relay. */
const store = new StateStore(config.dataDir, desktopCodec)
const { app, session } = createApp(store)

// Hashed assets never change; index.html must always be asked for again after an update, however
// it's reached (`/`, `/index.html` or a chat's address).
app.use('/assets/*', async (c, next) => {
  await next()
  if (c.res.ok) c.header('Cache-Control', 'public, max-age=31536000, immutable')
})
app.use('*', async (c, next) => {
  await next()
  if (c.res.headers.get('content-type')?.startsWith('text/html') && !c.req.path.startsWith('/api/')) c.header('Cache-Control', 'no-cache')
})
app.use('/*', serveStatic({ root: relativeToCwd(config.staticDir) }))
// A share reaches the server only when the installed app's service worker didn't take it: open the page, which says nothing came.
app.post('/share', (c) => c.redirect('/?share=1', 303))
app.get('*', async (c) => {
  if (c.req.path.startsWith('/api/')) return c.json({ error: 'not_found', message: 'No such API.' }, 404)
  // A build file that isn't there (an older page after an update) is missing, not the page.
  if (c.req.path.startsWith('/assets/')) return c.text('Not found', 404)
  try {
    c.header('Cache-Control', 'no-cache')
    return c.html(await readFile(`${config.staticDir}/index.html`, 'utf8'))
  } catch {
    return c.text('The page isn’t built. Run `pnpm build`, or use `pnpm dev` while developing.', 503)
  }
})

const server = serve({ fetch: app.fetch, port: config.port, hostname: config.host }, (info) => {
  console.log(`[usual-bot-web] ${config.build.version} (${config.build.build}) on http://${info.address}:${info.port}${config.demo ? ' (demo)' : ''}`)
  reportListening(info.port)
})

const sockets = new WebSocketServer({ noServer: true, perMessageDeflate: true, maxPayload: 64 * 1024 * 1024 })

/**
 * `/api/gateways/:id/ws` is the gateway's JSON-RPC socket. `/api/gateways/:id/socket?path=…` is any
 * other gateway socket under /api/ (a Bot's terminal, a screen): `auth=ticket` adds a fresh
 * ws-ticket, `auth=none` passes the query's own (a screen's `display_ticket`).
 */
server.on('upgrade', (request: IncomingMessage, socket: Duplex, head: Buffer) => {
  void (async () => {
    const reason =
      refusal({ host: request.headers.host, origin: request.headers.origin, secFetchSite: request.headers['sec-fetch-site'] as string | undefined }, config.hosts) ??
      (isDesktop && !carriesSecret(request.headers.cookie) ? 'Usual Bot Desktop answers only its own window.' : null)
    const url = new URL(request.url ?? '/', 'http://local')
    const match = /^\/api\/gateways\/([^/]+)\/(ws|socket)$/.exec(url.pathname)
    if (reason || !match) {
      socket.write(`HTTP/1.1 ${reason ? 403 : 404} ${reason ? 'Forbidden' : 'Not Found'}\r\n\r\n`)
      socket.destroy()
      return
    }
    const gateway = session(match[1]!)
    let upstream: string
    try {
      if (match[2] === 'ws') {
        upstream = await gateway.socketURL('/api/ws', new URLSearchParams({ ticket: await gateway.ticket() }))
      } else {
        const path = url.searchParams.get('path') ?? ''
        if (!gatewayPathAllowed(path)) throw new GatewayError(403, 'refused', 'Only the gateway’s API sockets pass through here.')
        const query = new URLSearchParams(url.searchParams)
        query.delete('path')
        query.delete('auth')
        if (url.searchParams.get('auth') !== 'none') query.set('ticket', await gateway.ticket())
        upstream = await gateway.socketURL(path, query)
      }
    } catch (error) {
      const status = error instanceof GatewayError ? error.status : 502
      // The page reads 4401 as "sign in again" and anything else as "try again".
      sockets.handleUpgrade(request, socket, head, (browser) => browser.close(status === 401 ? 4401 : 4502, closeReason((error as Error).message)))
      return
    }
    sockets.handleUpgrade(request, socket, head, (browser) => {
      // Runs outside the catch below: an address `ws` won't dial closes this socket, not the server.
      try {
        relay(browser, upstream)
      } catch (error) {
        console.error('[usual-bot-web] socket', error instanceof Error ? error.message : error)
        browser.close(4502, closeReason('Couldn’t reach the gateway’s socket.'))
      }
    })
  })().catch((error: unknown) => {
    // One socket going wrong never takes the server down.
    console.error('[usual-bot-web] socket', error instanceof Error ? error.message : error)
    socket.destroy()
  })
})

function relativeToCwd(path: string) {
  const cwd = process.cwd()
  return path.startsWith(cwd) ? path.slice(cwd.length + 1) || '.' : path
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    sockets.clients.forEach((client) => client.close(1001, 'server stopping'))
    server.close(() => process.exit(0))
    setTimeout(() => process.exit(0), 3_000).unref()
  })
}
