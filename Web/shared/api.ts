/**
 * The page ↔ server contract. The page talks only to our server; the server talks to gateways the
 * way the Mac app does (decisions in docs/agents/web.md). Gateway calls pass through
 * `/api/gateways/:id/http/<gateway path>` and `/api/gateways/:id/ws` unchanged.
 */

/** At most two gateways, one in use, as on the Mac (decisions.md › Gateways). */
export const MAX_GATEWAYS = 2

export interface BuildInfo {
  version: string
  /** UTC upload time, `YYYYMMDDHHMM`, the same number TestFlight shows; `0` for a local build. */
  build: number
  commit: string
}

export interface GatewaySummary {
  id: string
  name: string
  /** The address the server dials, e.g. `http://100.101.102.103:9119`. */
  address: string
  signedIn: boolean
  provider?: string
  userId?: string
  /** For a Hermes Cloud machine: the gateway whose Nous sign-in hands out its passes. */
  cloudHome?: string
}

export interface UpdateInfo {
  version: string
  build: number
}

export interface AppInfo {
  build: BuildInfo
  demo: boolean
  gateways: GatewaySummary[]
  /** Only set when this image checks for updates and a newer build exists. */
  update?: UpdateInfo
  /** The addresses a deployer allows (`USUALBOT_ALLOWED_GATEWAYS`); empty means any. */
  allowedGateways: string[]
  /** Usual Bot Desktop only: the saved sign-ins are there but couldn't be opened (`gateways` is then empty). */
  locked?: SavedSignInLock
}

/** `denied`: the Keychain gave no key (Deny, or it couldn't ask). `unreadable`: the key works, the saved value doesn't. */
export type SavedSignInLock = 'denied' | 'unreadable'

export interface SignInProvider {
  name: string
  /** True for a username/password form; otherwise the browser has to visit the gateway. */
  password: boolean
  label?: string
}

/** A Hermes Cloud machine to add, as the home gateway's `/api/cloud/machines` lists it. Our server reads its address from that list itself. */
export interface AddCloudMachineRequest {
  machine: string
  account: string
  name: string
}

export interface AddGatewayRequest {
  address: string
  name?: string
}

export interface PasswordSignInRequest {
  provider?: string
  username: string
  password: string
}

export interface BrowserSignInStart {
  /** Open this on the gateway; it ends on a 127.0.0.1 address that doesn't load. */
  url: string
}

export interface BrowserSignInFinish {
  /** The 127.0.0.1 address the browser ended on, pasted by the user. */
  url: string
}

/**
 * The sidebar's arrangement that isn't saved on the Bots themselves. A Bot's own section and pin
 * live in Hermes (`ui_meta['hermes-bots']`), so the official app sees them too; Hermes keeps no
 * list of sections, no order of pins and nothing for rooms, so the deployment keeps those here.
 */
export interface SharedSidebar {
  /** The sidebar's sections, in order, including empty ones. */
  sections?: Array<{ id: string; name: string }>
  /** Each room's section, by the room's contact ID (`room:<room_id>`). */
  roomSections?: Record<string, string>
  /** Pinned rooms, by contact ID. */
  pinnedRooms?: string[]
  /** Every pinned chat, Bots and rooms, in the order the user put them. */
  pinOrder?: string[]
}

/**
 * Settings every browser shares, per gateway. A PUT merges its top-level keys into what's kept,
 * so each part can be saved on its own.
 */
export interface SharedSettings extends SharedSidebar {
  [key: string]: unknown
}

/** Who the gateway says you're signed in as (`GET /api/auth/me`). */
export interface AccountInfo {
  displayName?: string
  email?: string
}

export interface ApiError {
  error: string
  /** A plain sentence that says what happened and what to do next. */
  message: string
}
