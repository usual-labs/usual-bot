import type { GatewayHTTP } from '@/gateway/http'
import { GatewayHTTPFailure } from '@/gateway/http'
import { local } from '@/lib/storage'
import { Observable } from '@/model/observable'
import { UsualPlugin } from '@/model/plugin'
import { demoPage, paintDemo } from '@/model/screen/demoDesktop'
import { messageBytes, relayPath, RelayClose, type SocketFactory, type SocketLike } from '@/model/screen/socket'

/**
 * How a Bot's browser is sent to this app: chosen in Settings, the same for every Bot, kept
 * per browser.
 */
export interface BrowserPicture {
  /** `dataSaver` is JPEG at 60, `standard` JPEG at 90 (the plugin's default), `best` PNG: lossless and several times bigger. */
  quality: 'dataSaver' | 'standard' | 'best'
  /** 1, or 2 for twice the pixels: sharper on a high-resolution screen, and about four times the data. */
  density: 1 | 2
}

export const BrowserPictureKeys = { quality: 'browserQuality', density: 'browserDensity' } as const

/** As chosen in Settings. */
export function savedBrowserPicture(): BrowserPicture {
  const quality = local.get(BrowserPictureKeys.quality)
  return {
    quality: quality === 'dataSaver' || quality === 'best' ? quality : 'standard',
    density: local.get(BrowserPictureKeys.density) === '2' ? 2 : 1
  }
}

export function saveBrowserPicture(picture: BrowserPicture) {
  local.set(BrowserPictureKeys.quality, picture.quality === 'standard' ? null : picture.quality)
  local.set(BrowserPictureKeys.density, picture.density === 2 ? '2' : null)
}

/** The feed's query for this picture; the plugin's defaults are left out. */
export function pictureQuery(picture: BrowserPicture): Record<string, string> {
  const query: Record<string, string> = {}
  if (picture.quality === 'dataSaver') query.quality = '60'
  if (picture.quality === 'best') query.format = 'png'
  if (picture.density === 2) query.density = '2'
  return query
}

export type BrowserConnection =
  | { kind: 'idle' }
  | { kind: 'connecting' }
  /** Connected, but the Bot's browser isn't open: it opens when the Bot browses. */
  | { kind: 'waiting' }
  | { kind: 'live' }
  | { kind: 'failed'; message: string }

/** The tab on show. */
export interface BrowserPage {
  url: string | null
  title: string | null
}

/** The feed's text messages are JSON objects; frames are JPEG or PNG, which never start with `{`. */
export function isFeedText(message: Uint8Array): boolean {
  return message[0] === 0x7b
}

/** A tab with nothing in it: what a browser opens with, and often goes back to when the Bot is done. */
function isBlank(url: string | null): boolean {
  return url !== null && /^(about:blank|chrome:\/\/(newtab|new-tab-page))\b/.test(url)
}

export interface BotBrowserOptions {
  gatewayId: string
  http: () => GatewayHTTP | null
  makeSocket: SocketFactory
  picture?: () => BrowserPicture
  /** Makes a picture's address from its bytes; `URL.createObjectURL` in the page. */
  makeImage?: (bytes: Uint8Array) => string
  freeImage?: (url: string) => void
  /** Draws a picture at most this often, the newest then: a small picture in a chat. */
  everyMs?: number
  /** The chat whose browser to show, when the Bot has none with your real profile: Hermes opens one per chat. */
  chat?: () => string | null
  /** The last picture stays when the browser closes, goes to a blank tab or this stops watching, until `forget`. A blank tab is never the picture. */
  keepsLast?: boolean
  isDemo?: boolean
  /** The demo: a Bot whose browser isn't set up yet. */
  demoLacks?: boolean
}

/**
 * A Bot's browser, live: the headless Chrome a Bot runs with your real browser profile on the
 * gateway host, streamed by the `usual-bot` plugin (`UsualPlugin`). Watch only. The plugin's status
 * route says whether the Bot has one; its feed is a socket through our server's relay with a
 * single-use ticket.
 */
export class BotBrowser extends Observable {
  /** The Bot browses with your real profile, headless: there's a browser to watch. */
  isAvailable = false
  /** Whether the gateway has the plugin, once asked. */
  hasPlugin: boolean | null = null
  /** The plugin can show the browser Hermes opened for a chat; one from before that can't. */
  showsChats = false
  /** There's a browser to show now, as the plugin last said. */
  isOpen = false
  /** A small picture in a chat: the browser step it was last watched for, which says whose reply it's from. */
  step: string | null = null
  connection: BrowserConnection = { kind: 'idle' }
  /** The page as last shown (an image address), and its size in pixels once drawn. */
  frame: string | null = null
  page: BrowserPage | null = null

  private socket: SocketLike | null = null
  private staleTickets = 0
  /** Whether the page can be seen. While it can't, frames still arrive but aren't drawn; the newest is when it can be seen again. */
  private seen = true
  private missedFrame: Uint8Array | null = null
  private lastDrawn = 0
  /** The tab on show is blank, and its pictures are passed over (`keepsLast`). */
  private skipsBlank = false
  private drawsNext: ReturnType<typeof setTimeout> | null = null
  /** Where the plugin answers: `usual-bot`'s routes, or `usual-browser`'s on a gateway with the plugins from before they merged. */
  private path: string = UsualPlugin.path
  private readonly options: BotBrowserOptions

  constructor(
    readonly profile: string,
    options: BotBrowserOptions
  ) {
    super()
    this.options = options
    if (options.isDemo && options.demoLacks) {
      this.hasPlugin = true
    } else if (options.isDemo) {
      this.isAvailable = true
      this.hasPlugin = true
      this.page = { url: 'https://flights.example.com/search?to=LIS', title: 'Flights to Lisbon' }
      this.frame = paintDemo(demoPage())
      this.connection = { kind: 'live' }
    }
  }

  get isDemo() {
    return this.options.isDemo === true
  }

  /** `isAvailable`, or `null` until the gateway has said. */
  get isSetUp(): boolean | null {
    return this.hasPlugin === null ? null : this.isAvailable
  }

  /** The gateway answers under the plugin's old name, `usual-browser`: there's one to update, not none. */
  get usesOldPlugin() {
    return this.hasPlugin === true && this.path === UsualPlugin.oldBrowserPath
  }

  // MARK: - Status

  /** Asks the plugin whether this Bot has a browser to watch. A gateway without the plugin has none. */
  async refresh() {
    const http = this.options.http()
    if (this.isDemo || !http) return
    const chat = this.options.chat?.()
    const query = encodeURIComponent(this.profile) + (chat ? `&chat=${encodeURIComponent(chat)}` : '')
    try {
      let status: { available?: boolean; browser?: boolean; chats?: boolean }
      try {
        status = await http(`${UsualPlugin.path}/status?bot=${query}`)
        this.path = UsualPlugin.path
      } catch (error) {
        if (!(error instanceof GatewayHTTPFailure && error.status === 404)) throw error
        status = await http(`${UsualPlugin.oldBrowserPath}/status?bot=${query}`)
        this.path = UsualPlugin.oldBrowserPath
      }
      this.isAvailable = status.available ?? false
      this.isOpen = status.browser ?? false
      this.showsChats = status.chats ?? false
      this.hasPlugin = true
    } catch (error) {
      if (!(error instanceof GatewayHTTPFailure && error.status === 404)) return
      this.isAvailable = false
      this.isOpen = false
      this.showsChats = false
      this.hasPlugin = false
    }
    this.changed()
  }

  // MARK: - Watching

  /** Opens the live view. Safe to call again: it starts over. */
  connect() {
    if (this.isDemo) return
    this.stopStream()
    this.connection = { kind: 'connecting' }
    const picture = (this.options.picture ?? savedBrowserPicture)()
    const chat = this.options.chat?.()
    const socket = this.options.makeSocket(
      relayPath(this.options.gatewayId, { path: `${this.path}/feed`, auth: 'ticket', query: { bot: this.profile, ...(chat ? { chat } : {}), ...pictureQuery(picture) } })
    )
    socket.binaryType = 'arraybuffer'
    this.socket = socket
    socket.onmessage = (event) => {
      if (this.socket !== socket) return
      const bytes = messageBytes(event.data)
      if (bytes) this.receive(bytes)
    }
    socket.onclose = (event) => {
      if (this.socket !== socket) return
      this.socket = null
      this.ended(event.code)
    }
    this.changed()
  }

  /** Closes the live view. */
  disconnect() {
    if (this.isDemo) return
    this.stopStream()
    this.connection = { kind: 'idle' }
    this.changed()
  }

  /** Watches for the browser step `step`. A picture from another reply goes first. */
  watchFor(step: string, isSameReply: boolean) {
    if (this.step === step) return
    if (!isSameReply) this.forget()
    this.step = step
    this.changed()
  }

  /** Lets the last picture go: it can show anything, so it's kept no longer than it's shown. */
  forget() {
    this.step = null
    if (this.isDemo) return this.changed()
    this.missedFrame = null
    this.dropFrame()
    this.changed()
  }

  private dropFrame() {
    if (this.frame) (this.options.freeImage ?? freeObjectURL)(this.frame)
    this.frame = null
    this.page = null
  }

  /** Draws the newest picture now, if it was waiting its turn: no other follows it. */
  private drawLast() {
    const missed = this.missedFrame
    this.missedFrame = null
    if (missed && this.options.keepsLast) this.showFrame(missed)
  }

  private stopStream() {
    this.drawLast()
    const socket = this.socket
    this.socket = null
    this.missedFrame = null
    this.skipsBlank = false
    this.lastDrawn = 0
    if (this.drawsNext) clearTimeout(this.drawsNext)
    this.drawsNext = null
    if (socket && socket.readyState <= 1) socket.close(RelayClose.normal)
  }

  /** Whether the page can be seen (the tab in front). A frame missed meanwhile is drawn when it can be again. */
  setSeen(seen: boolean) {
    const was = this.seen
    this.seen = seen
    if (!seen || was || !this.missedFrame) return
    const missed = this.missedFrame
    this.missedFrame = null
    if (this.connection.kind === 'live') this.showFrame(missed)
  }

  /** @internal A message from the feed. */
  receive(message: Uint8Array) {
    if (isFeedText(message)) {
      this.staleTickets = 0
      this.read(message)
    } else if (this.skipsBlank) {
      return
    } else if (!this.seen) {
      this.missedFrame = message.slice()
      if (this.connection.kind !== 'live') {
        this.connection = { kind: 'live' }
        this.changed()
      }
    } else {
      const wait = this.lastDrawn + (this.options.everyMs ?? 0) - Date.now()
      if (wait <= 0 || this.connection.kind !== 'live') return this.showFrame(message)
      this.missedFrame = message.slice()
      this.drawsNext ??= setTimeout(() => {
        this.drawsNext = null
        const missed = this.missedFrame
        if (!missed || !this.seen || this.connection.kind !== 'live') return
        this.missedFrame = null
        this.showFrame(missed)
      }, wait)
    }
  }

  private showFrame(bytes: Uint8Array) {
    this.lastDrawn = Date.now()
    const previous = this.frame
    this.frame = (this.options.makeImage ?? objectURL)(bytes)
    if (previous) (this.options.freeImage ?? freeObjectURL)(previous)
    this.connection = { kind: 'live' }
    this.changed()
  }

  private read(message: Uint8Array) {
    let json: { type?: unknown; state?: unknown; url?: unknown; title?: unknown }
    try {
      json = JSON.parse(new TextDecoder().decode(message))
    } catch {
      return
    }
    if (json.type === 'state') {
      if (json.state === 'waiting') {
        this.drawLast()
        this.connection = { kind: 'waiting' }
        if (!this.options.keepsLast) this.dropFrame()
      } else if (this.connection.kind !== 'live') {
        this.connection = { kind: 'live' }
      }
      this.changed()
    } else if (json.type === 'tab') {
      const url = typeof json.url === 'string' ? json.url : null
      const title = typeof json.title === 'string' ? json.title : null
      this.skipsBlank = this.options.keepsLast === true && isBlank(url)
      // What waits its turn is of the page before.
      if (this.skipsBlank) this.drawLast()
      else if (url !== null || title !== null) this.page = { url, title }
      else if (!this.options.keepsLast) this.page = null
      this.changed()
    }
  }

  private ended(code: number) {
    if (code === RelayClose.signedOut && this.staleTickets < 2) {
      // The ticket was spent or went stale on the way: one more try with a fresh one.
      this.staleTickets++
      return this.connect()
    }
    const message =
      code === RelayClose.signedOut
        ? 'The gateway refused the browser’s connection.'
        : code === 4404
          ? 'This Bot isn’t on the gateway anymore.'
          : 'Lost the connection to the browser.'
    this.connection = { kind: 'failed', message }
    this.changed()
  }
}

function objectURL(bytes: Uint8Array): string {
  const type = bytes[0] === 0x89 ? 'image/png' : 'image/jpeg'
  return URL.createObjectURL(new Blob([bytes.slice().buffer as ArrayBuffer], { type }))
}

function freeObjectURL(url: string) {
  if (url.startsWith('blob:')) URL.revokeObjectURL(url)
}
