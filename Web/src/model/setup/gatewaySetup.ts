/**
 * Port of HermesKit/Gateway/GatewaySetup.swift and AppLink.swift's `setup` link: what a setup
 * code holds, a gateway's address and maybe the name it goes by. Never a token or a password:
 * whoever scans it still signs in the usual way.
 *
 * The code is a `usualbot://setup?address=<url>&name=<name>` link, so an iPhone's Camera opens it in
 * the app. Anything else in the link is ignored. On the web the address is checked once more by our
 * server, which dials it (`server/address.ts`): it refuses plain http on the public internet, and an
 * address with a path, with its own words.
 */
import { MAX_GATEWAYS } from '@shared/api'
import type { AppModel } from '@/model/AppModel'
import { Observable } from '@/model/observable'

export interface GatewaySetup {
  /** As the link spells it: scheme, host, port, and a path if it has one. */
  address: string
  name: string | null
}

/** The longest name a code may give a gateway. */
export const setupNameLimit = 60

/** Why a code can't be used, in words (AppModel+Errors.swift). */
export class SetupProblem extends Error {}

export const setupWords = {
  notSetupCode: 'That isn’t a Usual Bot setup code.',
  invalid: 'That doesn’t look like a gateway address.',
  noCode: 'No code in that picture. Try one showing the whole code.',
  demo: 'The demo doesn’t connect to Hermes.'
}

/**
 * One line of plain text, at most `setupNameLimit` long: no line breaks, control or direction
 * characters. A name that looks like an address is dropped, so a link can't save
 * "hermes.example.com" as the name of a gateway somewhere else.
 */
export function cleanSetupName(name: string | null | undefined): string | null {
  if (name == null) return null
  const words = name.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\s]/gu, ' ').split(' ').filter(Boolean)
  if (!words.length) return null
  const line = words.join(' ')
  if (words.length === 1 && /[.:/]/.test(line)) return null
  return Array.from(line).slice(0, setupNameLimit).join('')
}

/** A code's address and name. Unlike a typed address, the code's must say `http://` or `https://`: a code is made by a program, so a missing scheme means it's malformed. */
export function gatewaySetup(address: string, name: string | null | undefined): GatewaySetup {
  const text = address.trim()
  let url: URL
  try {
    url = new URL(text)
  } catch {
    throw new SetupProblem(setupWords.invalid)
  }
  if ((url.protocol !== 'http:' && url.protocol !== 'https:') || !/^https?:\/\//i.test(text) || url.username || url.password || !url.hostname) {
    throw new SetupProblem(setupWords.invalid)
  }
  const path = url.pathname.replace(/\/+$/, '')
  return { address: `${url.protocol}//${url.host}${path}`, name: cleanSetupName(name) }
}

/** What a scanned code says. */
export function readSetupCode(text: string): GatewaySetup {
  let url: URL
  try {
    url = new URL(text.trim())
  } catch {
    throw new SetupProblem(setupWords.notSetupCode)
  }
  if (url.protocol !== 'usualbot:') throw new SetupProblem(setupWords.notSetupCode)
  // `usualbot://setup?…` reads as host `setup` where the browser knows the scheme, else as path `//setup`.
  const where = (url.host || url.pathname.replace(/^\/\//, '').split('/')[0]).toLowerCase()
  if (where !== 'setup') throw new SetupProblem(setupWords.notSetupCode)
  const address = url.searchParams.get('address')
  if (address === null) throw new SetupProblem(setupWords.notSetupCode)
  return gatewaySetup(address, url.searchParams.get('name'))
}

/** The link a code shows. Spaces as `%20`: the iPhone reads a `+` in a query as a plus. */
export function setupLink(setup: GatewaySetup): string {
  const encode = (value: string) => encodeURIComponent(value).replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)
  let link = `usualbot://setup?address=${encode(setup.address)}`
  if (setup.name) link += `&name=${encode(setup.name)}`
  return link
}

/** The host and port as the link spells them: what the question names, since anyone can make a link and choose its `name`. A look-alike host shows as its punycode. */
export function setupHost(setup: GatewaySetup): string {
  return new URL(setup.address).host
}

/** Plain http: someone on the network between our server and the gateway could read it. */
export function isUnencrypted(setup: GatewaySetup): boolean {
  return setup.address.toLowerCase().startsWith('http:')
}

/** Add: sign in to it. Switch: it's here, signed in, not in use. In use. Full: two gateways already. */
export type SetupChoice = { kind: 'add' } | { kind: 'switchTo'; id: string } | { kind: 'inUse' } | { kind: 'full' }

const sameAddress = (a: string, b: string) => a.replace(/\/+$/, '').toLowerCase() === b.replace(/\/+$/, '').toLowerCase()

/** What adding `setup` would do here. The server counts every gateway it keeps, signed in or not, against the limit. */
export function setupChoice(app: AppModel, setup: GatewaySetup): SetupChoice {
  const saved = app.gateways.find((gateway) => sameAddress(gateway.address, setup.address))
  if (saved) {
    if (!app.showsConnect && app.active) {
      if (saved.id === app.active.id) return { kind: 'inUse' }
      return saved.signedIn ? { kind: 'switchTo', id: saved.id } : { kind: 'add' }
    }
    // On the connect screen: the gateway Cancel goes back to is still signed in; another signs in again.
    return saved.id === app.returnGatewayId && saved.signedIn ? { kind: 'switchTo', id: saved.id } : { kind: 'add' }
  }
  return app.gateways.length < MAX_GATEWAYS ? { kind: 'add' } : { kind: 'full' }
}

/**
 * The code waiting for your yes, and the one the connect screen signs in to after it. Nothing
 * connects until you say yes; then the connect screen adds the address and asks how to sign in.
 */
export class GatewaySetups extends Observable {
  offer: GatewaySetup | null = null
  problem: string | null = null
  /** Said yes to: the connect screen starts from it, then says it's `used`. */
  accepted: GatewaySetup | null = null
  /** How many were said yes to, so the connect screen starts again for each. */
  acceptedCount = 0

  constructor(private readonly app: AppModel) {
    super()
  }

  /** Asks before adding what a scanned code names. */
  offerScanned(text: string) {
    try {
      this.show(readSetupCode(text))
    } catch (error) {
      this.showProblem(error instanceof SetupProblem ? error.message : setupWords.notSetupCode)
    }
  }

  /** The first setup code among a picture's codes, or why there isn't one. */
  offerFirst(payloads: string[]) {
    if (!payloads.length) return this.showProblem(setupWords.noCode)
    let problem = setupWords.notSetupCode
    for (const payload of payloads) {
      try {
        return this.show(readSetupCode(payload))
      } catch (error) {
        if (error instanceof SetupProblem) problem = error.message
      }
    }
    this.showProblem(problem)
  }

  show(setup: GatewaySetup) {
    this.problem = null
    this.offer = setup
    this.changed()
  }

  showProblem(text: string) {
    this.offer = null
    this.problem = text
    this.changed()
  }

  dismiss() {
    if (this.offer === null && this.problem === null) return
    this.offer = null
    this.problem = null
    this.changed()
  }

  /** Yes to the offer: switches to it, or leaves the gateway in use for the connect screen, which signs in to it. */
  accept() {
    const setup = this.offer
    if (!setup) return
    this.offer = null
    if (this.app.isDemo) return this.showProblem(setupWords.demo)
    const choice = setupChoice(this.app, setup)
    if (choice.kind === 'switchTo') this.app.switchTo(choice.id)
    if (choice.kind === 'add') {
      if (!this.app.showsConnect) this.app.addGateway()
      this.accepted = setup
      this.acceptedCount += 1
    }
    this.changed()
  }

  /** The connect screen started from the accepted code. */
  used() {
    if (this.accepted === null) return
    this.accepted = null
    this.changed()
  }
}

const setups = new WeakMap<AppModel, GatewaySetups>()

export function gatewaySetups(app: AppModel): GatewaySetups {
  let made = setups.get(app)
  if (!made) {
    made = new GatewaySetups(app)
    setups.set(app, made)
  }
  return made
}
