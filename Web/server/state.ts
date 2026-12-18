import { chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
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

/**
 * Everything the server remembers, in one JSON file on the data volume: gateway
 * sign-ins and the settings every browser shares. One account and a few kilobytes don't need a
 * database. Writes go to a temporary file that's renamed over the old one, so a crash never leaves
 * half a file, and they're queued, so two tabs refreshing a token can't interleave. Only the
 * server's user can read it: it holds gateway sign-ins.
 */
export class StateStore {
  private state: State | null = null
  private queue: Promise<unknown> = Promise.resolve()
  readonly path: string

  constructor(private readonly dir: string) {
    this.path = join(dir, 'state.json')
  }

  async read(): Promise<State> {
    if (this.state) return this.state
    try {
      const parsed = JSON.parse(await readFile(this.path, 'utf8')) as State
      this.state = parsed.version === 1 && Array.isArray(parsed.gateways) ? parsed : empty()
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      this.state = empty()
    }
    return this.state
  }

  /** Runs `change` on the current state and saves the result before the next change starts. */
  update<T>(change: (state: State) => T | Promise<T>): Promise<T> {
    const run = this.queue.then(async () => {
      const state = await this.read()
      const result = await change(state)
      await this.save(state)
      return result
    })
    this.queue = run.catch(() => undefined)
    return run
  }

  private async save(state: State) {
    await mkdir(this.dir, { recursive: true, mode: 0o700 })
    const temporary = `${this.path}.${process.pid}.tmp`
    await writeFile(temporary, JSON.stringify(state, null, 2), { mode: 0o600 })
    await chmod(temporary, 0o600)
    await rename(temporary, this.path)
  }
}

const empty = (): State => ({ version: 1, gateways: [] })
