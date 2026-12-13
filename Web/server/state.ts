import { chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { SavedSignInLock, SharedSettings } from '../shared/api.js'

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

/** Encrypts the file's text and back: Usual Bot Desktop's Keychain (`server/desktop.ts`). The image keeps it plain. */
export interface StateCodec {
  seal(text: string): Promise<string>
  /** Rejects with a `CodecError` when it can't. */
  open(text: string): Promise<string>
}

/** Why the codec couldn't: no key (the Keychain said no), or the key works and the value doesn't. */
export class CodecError extends Error {
  constructor(
    readonly reason: SavedSignInLock,
    message: string
  ) {
    super(message)
  }
}

/** The saved sign-ins are there but can't be opened; nothing reads or writes the file until `startOver`. */
export class StateLocked extends Error {
  constructor(readonly reason: SavedSignInLock) {
    super(reason === 'denied' ? 'Usual Bot Desktop couldn’t use its Keychain key, so it can’t open the saved sign-ins.' : 'The saved sign-ins can’t be read.')
  }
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
  private reading: Promise<State> | null = null
  private lock: SavedSignInLock | null = null
  /** After `startOver` without a key: sign-ins last until the server stops, and the file stays as it was. */
  private memoryOnly = false
  private queue: Promise<unknown> = Promise.resolve()
  readonly path: string

  constructor(
    private readonly dir: string,
    private readonly codec?: StateCodec
  ) {
    this.path = join(dir, 'state.json')
  }

  read(): Promise<State> {
    if (this.state) return Promise.resolve(this.state)
    // Asked once: a Keychain that said no isn't asked again on every request (only a relaunch asks).
    if (this.lock) return Promise.reject(new StateLocked(this.lock))
    // Requests that arrive while macOS is asking share the one open.
    this.reading ??= this.load().finally(() => {
      this.reading = null
    })
    return this.reading
  }

  private async load(): Promise<State> {
    try {
      let parsed = this.parseOuter(await readFile(this.path, 'utf8'))
      // A plain file from before the codec is read as it is, and sealed when next saved.
      if ('sealed' in parsed && typeof parsed.sealed === 'string') {
        // Never taken for an empty file: the next save would lose the sign-ins in it.
        if (!this.codec) throw new Error('The saved sign-ins are encrypted, and this server can’t decrypt them.')
        parsed = await this.openSealed(parsed.sealed)
      }
      this.state = 'version' in parsed && parsed.version === 1 && Array.isArray(parsed.gateways) ? parsed : empty()
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      this.state = empty()
    }
    return this.state
  }

  /** Why the saved sign-ins can't be opened, or null. Opens them first if nothing has yet. */
  async locked(): Promise<SavedSignInLock | null> {
    try {
      await this.read()
      return null
    } catch (error) {
      if (error instanceof StateLocked) return error.reason
      throw error
    }
  }

  /**
   * After a failed open, the person's choice to sign in again. The file is never overwritten: a
   * damaged one is kept beside it, and without a key nothing is written at all, so a later Allow
   * (at the next launch) still opens it.
   */
  startOver(): Promise<void> {
    const run = this.queue.then(async () => {
      if (!this.lock) return
      if (this.lock === 'denied') this.memoryOnly = true
      else await rename(this.path, join(this.dir, `state.unreadable-${new Date().toISOString().replace(/[:.]/g, '-')}.json`))
      this.lock = null
      this.state = empty()
    })
    this.queue = run.catch(() => undefined)
    return run
  }

  private parseOuter(text: string): State | { sealed?: unknown } {
    try {
      return JSON.parse(text) as State | { sealed?: unknown }
    } catch (error) {
      // In the app, a damaged file is offered a fresh start that keeps it (`startOver`); the image's stays an error.
      if (!this.codec) throw error
      this.lock = 'unreadable'
      throw new StateLocked(this.lock)
    }
  }

  private async openSealed(sealed: string): Promise<State> {
    let text: string
    try {
      text = await this.codec!.open(sealed)
    } catch (error) {
      this.lock = error instanceof CodecError ? error.reason : 'unreadable'
      throw new StateLocked(this.lock)
    }
    try {
      return JSON.parse(text) as State
    } catch {
      this.lock = 'unreadable'
      throw new StateLocked(this.lock)
    }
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
    if (this.memoryOnly) return
    await mkdir(this.dir, { recursive: true, mode: 0o700 })
    const temporary = `${this.path}.${process.pid}.tmp`
    const text = JSON.stringify(state, null, 2)
    await writeFile(temporary, this.codec ? JSON.stringify({ sealed: await this.codec.seal(text) }) : text, { mode: 0o600 })
    await chmod(temporary, 0o600)
    await rename(temporary, this.path)
  }
}

const empty = (): State => ({ version: 1, gateways: [] })
