import WebSocket, { type RawData } from 'ws'
import { closeReason } from './security.js'

/**
 * Passes one browser socket through to one gateway socket, frame for frame. The page speaks the
 * gateway's protocol itself; the server only adds the sign-in, as the ticket in the
 * upstream address. No Origin header goes upstream: to the gateway this is an app, like the Mac.
 */
export function relay(browser: WebSocket, upstreamURL: string, onClose?: () => void) {
  const queued: Array<{ data: RawData; binary: boolean }> = []
  const upstream = new WebSocket(upstreamURL, { perMessageDeflate: true, handshakeTimeout: 15_000 })
  let closed = false

  const close = (socket: WebSocket, code: number, reason: string) => {
    if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) {
      // 1005, 1006 and 1015 can't be sent; anything else outside the app range becomes 1011.
      const sendable = code === 1000 || (code >= 3000 && code <= 4999) || (code >= 1001 && code <= 1014 && ![1005, 1006].includes(code))
      socket.close(sendable ? code : 1011, closeReason(reason))
    }
  }
  const finish = () => {
    if (closed) return
    closed = true
    onClose?.()
  }

  browser.on('message', (data, binary) => {
    if (upstream.readyState === WebSocket.OPEN) upstream.send(data, { binary })
    else queued.push({ data, binary })
  })
  upstream.on('open', () => {
    for (const { data, binary } of queued.splice(0)) upstream.send(data, { binary })
  })
  upstream.on('message', (data, binary) => {
    if (browser.readyState === WebSocket.OPEN) browser.send(data, { binary })
  })
  upstream.on('unexpected-response', (_request, response) => {
    // 4401-ish: the ticket was refused; the page asks again with a fresh one.
    close(browser, response.statusCode === 401 || response.statusCode === 403 ? 4401 : 4502, `gateway answered ${response.statusCode}`)
    upstream.terminate()
    finish()
  })
  upstream.on('error', () => {
    close(browser, 4502, 'gateway unreachable')
    finish()
  })
  upstream.on('close', (code, reason) => {
    close(browser, code, reason.toString())
    finish()
  })
  browser.on('close', (code, reason) => {
    close(upstream, code, reason.toString())
    finish()
  })
  browser.on('error', () => {
    upstream.terminate()
    finish()
  })
}
