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
}

export interface SignInProvider {
  name: string
  /** True for a username/password form; otherwise the browser has to visit the gateway. */
  password: boolean
  label?: string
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

/** Settings every browser shares, per gateway: sidebar sections and pinned chats. */
export interface SharedSettings {
  sections?: unknown
  pinned?: string[]
  [key: string]: unknown
}

export interface ApiError {
  error: string
  /** A plain sentence that says what happened and what to do next. */
  message: string
}
