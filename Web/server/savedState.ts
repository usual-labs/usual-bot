import type { SharedSettings } from '../shared/api.js'
import type { ScoringService } from '../shared/scoring.js'

/** A gateway's sign-in. */
export interface Tokens {
  accessToken: string
  refreshToken: string
  /** Seconds since 1970. */
  expiresAt: number
  provider: string
  userId: string
}

/** A Hermes Cloud machine's link to the gateway that hands out its passes. */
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
  /** The person's own keys for scoring replies (server/scoring.ts). */
  scoringKeys?: Partial<Record<ScoringService, string>>
  /** When each was last changed here, in ms: one with a time and no key was removed. None for a key from before they could sync. */
  scoringKeyTimes?: Partial<Record<ScoringService, number>>
}

/** Where the sign-ins are kept: `StateStore`'s file here, the Keychain in the iPhone app. */
export interface SavedState {
  read(): Promise<State>
  /** Runs `change` on the current state and saves the result before the next change starts. */
  update<T>(change: (state: State) => T | Promise<T>): Promise<T>
}
