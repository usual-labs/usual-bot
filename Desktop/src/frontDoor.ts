import { createServer, request as httpRequest, type IncomingHttpHeaders, type IncomingMessage } from 'node:http'
import { request as httpsRequest } from 'node:https'
import type { AddressInfo } from 'node:net'
import type { Duplex } from 'node:stream'
import { stackPolicy } from './watch/freezes.js'

/**
 * The one address the app's windows load. `/api` always goes to the app's own server, which holds
 * the sign-ins; the screens come from there too, or from another server (`pageAddress.ts`), such as
 * Vite with a change you're making. Changing `page` and reloading is the whole switch: the address
 * stays the same, so the page keeps its storage, and nothing is signed in to again.
 *
 * This launch's secret (the cookie) goes only to the app's own server, never to the other one.
 */
export interface FrontDoor {
  origin: string
  port: number
  /** Where the screens come from; `null` for the app itself. */
  page: string | null
  close(): void
}

export async function openFrontDoor(options: { api: string; page: string | null; port?: number | undefined }): Promise<FrontDoor> {
  const target = (path: string | undefined) => (door.page === null || isAPI(path) ? { origin: options.api, isOwn: true } : { origin: door.page, isOwn: false })

  const server = createServer((incoming, outgoing) => {
    const { origin, isOwn } = target(incoming.url)
    const passed = send(origin, incoming, isOwn)
    passed.on('response', (response) => {
      outgoing.writeHead(response.statusCode ?? 502, response.statusMessage, { ...response.headers, 'document-policy': stackPolicy })
      // Before the body, so an answer that breaks off isn't taken for a server that never answered.
      outgoing.flushHeaders()
      response.pipe(outgoing)
      response.on('error', () => outgoing.destroy())
    })
    passed.on('error', () => {
      if (outgoing.headersSent) return outgoing.destroy()
      if (isOwn) {
        outgoing.writeHead(502, { 'content-type': 'application/json' })
        return outgoing.end(JSON.stringify({ error: 'unreachable', message: 'Usual Bot’s own server isn’t answering. Quit Usual Bot and open it again.' }))
      }
      outgoing.writeHead(502, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
      return outgoing.end(nobodyHome(origin))
    })
    // The window left before the answer came.
    outgoing.on('close', () => passed.destroy())
    incoming.pipe(passed)
  })

  // The gateway's sockets (`/api/…`), and Vite's, which says what changed.
  server.on('upgrade', (incoming: IncomingMessage, socket: Duplex, head: Buffer) => {
    const { origin, isOwn } = target(incoming.url)
    const passed = send(origin, incoming, isOwn)
    socket.on('error', () => passed.destroy())
    passed.on('upgrade', (response, upstream, first) => {
      socket.write(headOf(response))
      if (first.length > 0) socket.write(first)
      if (head.length > 0) upstream.write(head)
      upstream.on('error', () => socket.destroy())
      socket.on('error', () => upstream.destroy())
      upstream.on('close', () => socket.destroy())
      socket.on('close', () => upstream.destroy())
      upstream.pipe(socket).pipe(upstream)
    })
    // Refused: the answer as it came, then the end.
    passed.on('response', (response) => {
      socket.write(headOf(response))
      response.pipe(socket)
    })
    passed.on('error', () => socket.destroy())
    passed.end()
  })

  const port = await listen(server, options.port)
  const door: FrontDoor = { origin: `http://127.0.0.1:${port}`, port, page: options.page, close: () => void server.close() }
  return door
}

function isAPI(path: string | undefined): boolean {
  return path === '/api' || (path ?? '').startsWith('/api/')
}

function send(origin: string, incoming: IncomingMessage, isOwn: boolean) {
  const url = new URL(origin)
  const headers: IncomingHttpHeaders = { ...incoming.headers }
  if (!isOwn) {
    // The other server hears from itself, with nothing of the app's.
    headers.host = url.host
    delete headers.cookie
    delete headers.origin
    delete headers.referer
  }
  const request = url.protocol === 'https:' ? httpsRequest : httpRequest
  return request({ protocol: url.protocol, hostname: url.hostname.replace(/^\[|\]$/g, ''), port: url.port, method: incoming.method, path: incoming.url, headers })
}

function headOf(response: IncomingMessage): string {
  const lines = [`HTTP/1.1 ${response.statusCode} ${response.statusMessage}`]
  for (let index = 0; index < response.rawHeaders.length; index += 2) lines.push(`${response.rawHeaders[index]}: ${response.rawHeaders[index + 1]}`)
  return lines.join('\r\n') + '\r\n\r\n'
}

/** The same port each launch when it's free, as a page's storage belongs to its address. */
function listen(server: ReturnType<typeof createServer>, wanted: number | undefined): Promise<number> {
  return new Promise((resolve, reject) => {
    const attempt = (port: number) => {
      const failed = (error: NodeJS.ErrnoException) => {
        if (port !== 0 && (error.code === 'EADDRINUSE' || error.code === 'EACCES')) attempt(0)
        else reject(error)
      }
      server.once('error', failed)
      server.listen(port, '127.0.0.1', () => {
        server.off('error', failed)
        resolve((server.address() as AddressInfo).port)
      })
    }
    attempt(wanted ?? 0)
  })
}

/** Shown in the window while the other server is down; it looks again every two seconds. */
function nobodyHome(origin: string): string {
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="2"><title>Usual Bot</title>
<style>:root{color-scheme:light dark}body{font:14px/1.5 system-ui;margin:0;height:100vh;display:grid;place-items:center;text-align:center;-webkit-app-region:drag}p{margin:4px 0}</style>
<div><p><b>Nothing answers at ${origin.replace(/[<>&"]/g, '')}.</b></p><p>Start that server, or choose View › Load Screens From › This App.</p></div>`
}
