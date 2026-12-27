import type { SharedSettings } from '../shared/api.js'

/** A gateway's sign-in as the Mac keeps it (HermesKit TokenSet). */
export interface Tokens {
  accessToken: string
  refreshToken: string
  /** Seconds since 1970. */
  expiresAt: number
  provider: string
  userId: string
}

/** A Hermes Cloud machine's link to the gateway that hands out its passes (HermesKit CloudLink). */
export interface CloudLink {
  /** The gateway whose Nous sign-in lists the machine and mints its passes. */
  home: string
  machine: string
  account: string
}

export interface SavedGateway {
  id: string
  name: string
  address: string
  tokens?: Tokens
  shared?: SharedSettings
  /** Set for a Hermes Cloud machine, whose sign-in is a pass from `home` (`server/cloud.ts`). */
  cloud?: CloudLink
}

export interface State {
  version: 1
  gateways: SavedGateway[]
}

/** Where the sign-ins are kept: `StateStore`'s file here, the Keychain in the iPhone trial. */
export interface SavedState {
  read(): Promise<State>
  /** Runs `change` on the current state and saves the result before the next change starts. */
  update<T>(change: (state: State) => T | Promise<T>): Promise<T>
}
