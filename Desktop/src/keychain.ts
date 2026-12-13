/**
 * The saved sign-ins' key, through Electron's asynchronous `safeStorage`: Chromium reads the
 * Keychain on a worker thread (`KeychainKeyProvider`), so a pending "wants to use your confidential
 * information" prompt never holds up the window, the menus or Quit. The blocking calls did: the
 * prompt froze the whole app until it was answered.
 *
 * Chromium asks the Keychain once per launch and keeps the answer, so a Deny isn't asked again until
 * the app is opened again, and nothing here loops on the prompt.
 */
export interface AsyncSafeStorage {
  encryptStringAsync(text: string): Promise<Buffer>
  decryptStringAsync(sealed: Buffer): Promise<{ result: string }>
}

export type KeychainFailure = 'denied' | 'unreadable'

export class KeychainError extends Error {
  constructor(
    readonly reason: KeychainFailure,
    message: string
  ) {
    super(message)
  }
}

export class Keychain {
  private pending = 0
  private notice: ReturnType<typeof setTimeout> | null = null
  private shown = false
  private denied = false

  /**
   * `onWaiting` hears true once a call has taken longer than `noticeAfter` (a first read of the key
   * is a few milliseconds unless macOS is asking), and false when nothing is pending any more.
   */
  constructor(
    private readonly storage: AsyncSafeStorage,
    private readonly onWaiting: (waiting: boolean) => void,
    private readonly noticeAfter = 400
  ) {}

  get waiting(): boolean {
    return this.shown
  }

  /** Whether a call is still out: a Keychain prompt may be up. */
  get busy(): boolean {
    return this.pending > 0
  }

  async seal(text: string): Promise<string> {
    if (this.denied) throw noKey()
    try {
      return (await this.track(this.storage.encryptStringAsync(text))).toString('base64')
    } catch {
      // Encrypting fails only without a key.
      this.denied = true
      throw noKey()
    }
  }

  async open(base64: string): Promise<string> {
    if (this.denied) throw noKey()
    try {
      return (await this.track(this.storage.decryptStringAsync(Buffer.from(base64, 'base64')))).result
    } catch {
      // Tell no key from a value that doesn't open with it: only the first can encrypt nothing.
      try {
        await this.storage.encryptStringAsync('Usual Bot')
      } catch {
        this.denied = true
        throw noKey()
      }
      throw new KeychainError('unreadable', 'The saved sign-ins don’t open with this Mac’s Keychain key: the file is damaged, or the key changed.')
    }
  }

  private async track<T>(call: Promise<T>): Promise<T> {
    this.pending += 1
    this.notice ??= setTimeout(() => {
      this.shown = true
      this.onWaiting(true)
    }, this.noticeAfter)
    try {
      return await call
    } finally {
      this.pending -= 1
      if (this.pending === 0) {
        if (this.notice) clearTimeout(this.notice)
        this.notice = null
        if (this.shown) {
          this.shown = false
          this.onWaiting(false)
        }
      }
    }
  }
}

const noKey = () => new KeychainError('denied', 'macOS didn’t let Usual Bot Desktop use its key in the Keychain.')
