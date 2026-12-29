/**
 * What this Mac says a little later, while you aren't at it: your iPhone hears at once, and once you've read
 * or answered it there, the Mac stays quiet. The gateway's plugin does the same for the devices it pushes to.
 */

/** The plugin's `LATER`. */
export const laterMs = 20_000

interface About {
  gatewayId: string
  chat: string
  alertId: string
}

export class Later {
  private readonly waiting = new Map<(stands: boolean) => void, About>()

  /** Waits; `false` as soon as what it's about was read or taken back. */
  stands(about: About): Promise<boolean> {
    return new Promise((resolve) => {
      const done = (stands: boolean) => {
        clearTimeout(timer)
        this.waiting.delete(done)
        resolve(stands)
      }
      const timer = setTimeout(() => done(true), laterMs)
      this.waiting.set(done, about)
    })
  }

  drop(isGone: (about: About) => boolean) {
    for (const [done, about] of [...this.waiting]) if (isGone(about)) done(false)
  }
}
