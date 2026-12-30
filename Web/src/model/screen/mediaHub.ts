/**
 * Each Bot's shells, computer and browser, made when first asked for and kept while its gateway is the one
 * in use, so changing tab or Bot leaves them running. A shell ends with its tab (`panesOf`), and leaving the
 * gateway closes them all. `display.*` events and the link coming back reach the screens here.
 */
import { page } from '@/lib/page'
import type { AppModel } from '@/model/AppModel'
import { profileOf, type Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { panesOf } from '@/model/pane/panes'
import { typedUnencrypted } from '@/model/gateway/unencrypted'
import { BotBrowser, type BotBrowserOptions } from '@/model/screen/botBrowser'
import { BotScreen } from '@/model/screen/botScreen'
import { liveScreenMs } from '@/model/screen/liveScreen'
import { openBrowserSocket, type SocketFactory } from '@/model/screen/socket'
import { BotTerminal } from '@/model/terminal/botTerminal'

/** The demo's one Bot with neither set up, to show what the buttons do then. */
const lacksInDemo = (contact: Contact) => contact.id === 'scribe'

export interface MediaHubOptions {
  makeSocket?: SocketFactory
  /** A browser picture's address from its bytes, where the page's own way isn't there. */
  makeImage?: (bytes: Uint8Array) => string
}

export class MediaHub {
  private gateway: GatewayModel | null = null
  /** By Bot, then by the tab each is in. */
  private terminals = new Map<string, Map<string, BotTerminal>>()
  private screens = new Map<string, BotScreen>()
  private browsers = new Map<string, BotBrowser>()
  private glimpses = new Map<string, BotBrowser>()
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

  /** The shell of `contact`'s in the tab `id`. Call `refresh()` to learn whether it has one to open. */
  terminal(gateway: GatewayModel, contact: Contact, id: string): BotTerminal {
    this.follow(gateway)
    const shells = this.made(this.terminals, contact, () => new Map<string, BotTerminal>())
    let shell = shells.get(id)
    if (!shell) {
      shell = new BotTerminal(profileOf(contact), { gatewayId: gateway.id, http: () => (gateway.onlineLink ? gateway.http : null), makeSocket: this.makeSocket, isDemo: gateway.isDemo })
      shells.set(id, shell)
    }
    return shell
  }

  /** Ends the shell in a tab that closed, with what runs in it. */
  endTerminal(contactId: string, id: string) {
    this.terminals.get(contactId)?.get(id)?.stop()
    this.terminals.get(contactId)?.delete(id)
  }

  /** `contact`'s computer. Call `refresh()` to learn whether it has one. */
  screen(gateway: GatewayModel, contact: Contact): BotScreen {
    this.follow(gateway)
    return this.made(this.screens, contact, () =>
      new BotScreen(profileOf(contact), {
        gatewayId: gateway.id,
        link: () => gateway.onlineLink,
        makeSocket: this.makeSocket,
        isUnencrypted: () => typedUnencrypted(page.reached, gateway.summary.address),
        isDemo: gateway.isDemo,
        demoLacks: lacksInDemo(contact)
      })
    )
  }

  /** `contact`'s browser. Call `refresh()` to learn whether it has one to watch. */
  browser(gateway: GatewayModel, contact: Contact): BotBrowser {
    this.follow(gateway)
    return this.made(this.browsers, contact, () => this.makeBrowser(gateway, contact))
  }

  /** `contact`'s browser as the small picture in its chat: a feed of its own, so opening and closing the full view leaves it be. */
  glimpse(gateway: GatewayModel, contact: Contact): BotBrowser {
    this.follow(gateway)
    return this.made(this.glimpses, contact, () => this.makeBrowser(gateway, contact, { picture: () => ({ quality: 'dataSaver', density: 1 }), everyMs: liveScreenMs, keepsLast: true }))
  }

  private makeBrowser(gateway: GatewayModel, contact: Contact, more: Partial<BotBrowserOptions> = {}): BotBrowser {
    return new BotBrowser(profileOf(contact), { gatewayId: gateway.id, http: () => (gateway.onlineLink ? gateway.http : null), makeSocket: this.makeSocket, makeImage: this.options.makeImage, isDemo: gateway.isDemo, chat: () => gateway.threads.get(contact.id)?.storedSessionId ?? null, demoLacks: lacksInDemo(contact), ...more })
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
      model.events.on('agentMoved', ({ from }) => this.forget(from)),
      panesOf(model).onClose((contactId, tab) => tab.kind === 'terminal' && this.endTerminal(contactId, tab.id))
    ]
  }

  private forget(contactId: string) {
    for (const shell of this.terminals.get(contactId)?.values() ?? []) shell.stop()
    this.screens.get(contactId)?.disconnect()
    this.browsers.get(contactId)?.disconnect()
    this.glimpses.get(contactId)?.disconnect()
    this.glimpses.get(contactId)?.forget()
    this.terminals.delete(contactId)
    this.screens.delete(contactId)
    this.browsers.delete(contactId)
    this.glimpses.delete(contactId)
  }

  private closeAll() {
    for (const off of this.unsubscribe) off()
    this.unsubscribe = []
    for (const shells of this.terminals.values()) for (const shell of shells.values()) shell.stop()
    for (const screen of this.screens.values()) screen.disconnect()
    for (const browser of [...this.browsers.values(), ...this.glimpses.values()]) browser.disconnect()
    for (const glimpse of this.glimpses.values()) glimpse.forget()
    this.terminals.clear()
    this.screens.clear()
    this.browsers.clear()
    this.glimpses.clear()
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
