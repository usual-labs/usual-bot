/**
 * Port of HermesKit/Stores/AppModel+Terminal.swift, AppModel+Screen.swift and AppModel+Browser.swift:
 * each Bot's shell, computer and browser, made when first asked for and kept while its gateway is
 * the one in use, so hiding the terminal or switching Bots leaves them running. Leaving the gateway
 * closes them all, as the Mac's sign-out does. `display.*` events and the link coming back reach
 * the screens here, as `AppModel.apply(event)` hands them on.
 */
import { page } from '@/lib/page'
import type { AppModel } from '@/model/AppModel'
import { profileOf, type Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { BotBrowser } from '@/model/screen/botBrowser'
import { BotScreen } from '@/model/screen/botScreen'
import { openBrowserSocket, type SocketFactory } from '@/model/screen/socket'
import { BotTerminal } from '@/model/terminal/botTerminal'

export interface MediaHubOptions {
  makeSocket?: SocketFactory
  /** A browser picture's address from its bytes, where the page's own way isn't there. */
  makeImage?: (bytes: Uint8Array) => string
}

export class MediaHub {
  private gateway: GatewayModel | null = null
  private terminals = new Map<string, BotTerminal>()
  private screens = new Map<string, BotScreen>()
  private browsers = new Map<string, BotBrowser>()
  private unsubscribe: Array<() => void> = []
  private readonly makeSocket: SocketFactory

  constructor(
    app: AppModel,
    private readonly options: MediaHubOptions = {}
  ) {
    this.makeSocket = options.makeSocket ?? openBrowserSocket
    app.events.on('activeChanged', (model) => this.follow(model))
    this.follow(app.active)
  }

  /** `contact`'s shell. Call `refresh()` to learn whether it has one to open. */
  terminal(gateway: GatewayModel, contact: Contact): BotTerminal {
    this.follow(gateway)
    return this.made(this.terminals, contact, () => new BotTerminal(profileOf(contact), { gatewayId: gateway.id, http: () => (gateway.onlineLink ? gateway.http : null), makeSocket: this.makeSocket, isDemo: gateway.isDemo }))
  }

  /** `contact`'s computer. Call `refresh()` to learn whether it has one. */
  screen(gateway: GatewayModel, contact: Contact): BotScreen {
    this.follow(gateway)
    return this.made(this.screens, contact, () =>
      new BotScreen(profileOf(contact), {
        gatewayId: gateway.id,
        link: () => gateway.onlineLink,
        makeSocket: this.makeSocket,
        // Two hops on the web: this browser to our server, and our server to the gateway.
        isUnencrypted: () => isUnencrypted(gateway.summary.address) || (page.reached !== null && isUnencrypted(page.reached.origin)),
        isDemo: gateway.isDemo
      })
    )
  }

  /** `contact`'s browser. Call `refresh()` to learn whether it has one to watch. */
  browser(gateway: GatewayModel, contact: Contact): BotBrowser {
    this.follow(gateway)
    return this.made(this.browsers, contact, () => new BotBrowser(profileOf(contact), { gatewayId: gateway.id, http: () => (gateway.onlineLink ? gateway.http : null), makeSocket: this.makeSocket, makeImage: this.options.makeImage, isDemo: gateway.isDemo }))
  }

  private made<T>(map: Map<string, T>, contact: Contact, make: () => T): T {
    let value = map.get(contact.id)
    if (!value) {
      value = make()
      map.set(contact.id, value)
    }
    return value
  }

  /** The gateway in use; anything kept for another one closes. */
  private follow(model: GatewayModel | null) {
    if (model === this.gateway) return
    this.closeAll()
    this.gateway = model
    if (!model) return
    this.unsubscribe = [
      model.events.on('event', (event) => {
        if (event.type.startsWith('display.')) for (const screen of this.screens.values()) screen.apply(event)
      }),
      model.events.on('online', () => {
        for (const screen of this.screens.values()) screen.linkChanged()
      }),
      model.events.on('agentForgotten', (id) => this.forget(id)),
      model.events.on('agentMoved', ({ from }) => this.forget(from))
    ]
  }

  private forget(contactId: string) {
    this.terminals.get(contactId)?.stop()
    this.screens.get(contactId)?.disconnect()
    this.browsers.get(contactId)?.disconnect()
    this.terminals.delete(contactId)
    this.screens.delete(contactId)
    this.browsers.delete(contactId)
  }

  private closeAll() {
    for (const off of this.unsubscribe) off()
    this.unsubscribe = []
    for (const terminal of this.terminals.values()) terminal.stop()
    for (const screen of this.screens.values()) screen.disconnect()
    for (const browser of this.browsers.values()) browser.disconnect()
    this.terminals.clear()
    this.screens.clear()
    this.browsers.clear()
  }
}

const hubs = new WeakMap<AppModel, MediaHub>()

/** The app's one hub. */
export function mediaHub(app: AppModel): MediaHub {
  let hub = hubs.get(app)
  if (!hub) {
    hub = new MediaHub(app)
    hubs.set(app, hub)
  }
  return hub
}

/**
 * Port of HermesKit/Gateway/GatewayAddress.swift's `isUnencrypted`: plain `http` that leaves the
 * machine outside a tunnel, so others on the network can read it. Loopback stays on the machine
 * (`*.localhost` too, which resolves there) and Tailscale encrypts its traffic itself.
 */
export function isUnencrypted(address: string): boolean {
  try {
    const url = new URL(address)
    if (url.protocol !== 'http:') return false
    const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase()
    if (host === 'localhost' || host.endsWith('.localhost') || /^127\./.test(host) || host === '::1') return false
    if (host.endsWith('.ts.net') || host.startsWith('fd7a:115c:a1e0:')) return false
    const octets = /^(\d+)\.(\d+)\./.exec(host)
    if (octets && Number(octets[1]) === 100 && Number(octets[2]) >= 64 && Number(octets[2]) <= 127) return false
    return true
  } catch {
    return false
  }
}
