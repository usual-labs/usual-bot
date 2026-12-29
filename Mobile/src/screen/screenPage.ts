/**
 * The socket a Bot's computer is drawn from, as `BotScreen` knows sockets. On the phone the page that
 * draws it (`src/pages/screen.js`) opens it itself; this passes on what the model says and hears.
 */
import type { SocketFactory, SocketLike } from '@/model/screen/socket'
import { watch } from '@/model/watch/watch'
import { session } from '../phone/api'
import { openPhoneSocket, targetOf } from '../phone/openSocket'
import { goesThrough } from '../phone/tailnet'
import { native as tailnet } from '../../modules/tailnet'

export class ScreenPageSocket implements SocketLike {
  binaryType: BinaryType = 'arraybuffer'
  onopen: SocketLike['onopen'] = null
  onmessage: SocketLike['onmessage'] = null
  onclose: SocketLike['onclose'] = null
  onerror: SocketLike['onerror'] = null
  readyState = 0
  /** Runs code in the page while it's shown. */
  runInPage: ((code: string) => void) | null = null
  /** Where the page dials, and the gateway's own address, which the page has to come from: the gateway checks. */
  readonly place: Promise<{ address: string; origin: string }>
  private readonly closers: Array<(event: CloseEvent) => void> = []

  constructor(gatewayId: string, path: string, query: URLSearchParams) {
    const gateway = session(gatewayId)
    this.place = Promise.all([gateway.socketURL(path, query), gateway.saved()]).then(async ([address, saved]) => {
      await tailnet?.proxyPages(goesThrough(address))
      return { address, origin: saved.address }
    })
  }

  /** The page dials itself; nothing is sent through here. */
  send() {}

  addEventListener(_type: 'close', listener: (event: CloseEvent) => void) {
    this.closers.push(listener)
  }

  close(code = 1000, reason = '') {
    if (this.readyState > 1) return
    this.runInPage?.(`usual.close(${code}, ${JSON.stringify(reason)});true`)
    this.closed(code, reason)
  }

  opened() {
    this.readyState = 1
  }

  /** The page's socket is gone, or the page. */
  closed(code: number, reason: string) {
    if (this.readyState === 3) return
    this.readyState = 3
    watch('screen.closed', { code })
    // An upgrade the gateway refuses, or one that never got there, is all 1006 to a page.
    const event = { code: code === 1006 ? 4502 : code, reason } as CloseEvent
    this.onclose?.(event)
    for (const closer of this.closers) closer(event)
  }
}

/** A computer's socket is its page's; the browser's feed is the phone's own. */
export const openScreenSocket: SocketFactory = (address) => {
  const { gatewayId, path, query } = targetOf(address)
  return path.startsWith('/api/display/') ? new ScreenPageSocket(gatewayId, path, query) : openPhoneSocket(address)
}
