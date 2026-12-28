import { pageAddress } from './pageAddress.js'

/** The switches the app reads at launch. */
export interface Launch {
  /** `USUALBOT_DEMO=1`: the page's made-up gateways, its own data folder, no Keychain. */
  demo: boolean
  /** `USUALBOT_DESKTOP_HIDDEN=1`: the window never shows or takes focus, and no notification appears (the smoke test). */
  hidden: boolean
  /**
   * `USUALBOT_DESKTOP_HIDDEN=painting`: hidden as above, but the page draws as if its window were
   * shown behind others, so the smoke test can measure what a visible window costs.
   */
  painting: boolean
  /** `USUALBOT_DESKTOP_DATA`: another data folder altogether (the smoke test's). */
  dataDir: string | null
  /** `USUALBOT_DESKTOP_PAGE`: the server this launch's screens come from (`pnpm live`), not remembered. */
  page: string | null
}

export function launchFrom(env: Record<string, string | undefined>): Launch {
  return {
    demo: env.USUALBOT_DEMO === '1',
    hidden: env.USUALBOT_DESKTOP_HIDDEN === '1' || env.USUALBOT_DESKTOP_HIDDEN === 'painting',
    painting: env.USUALBOT_DESKTOP_HIDDEN === 'painting',
    dataDir: env.USUALBOT_DESKTOP_DATA?.trim() || null,
    page: pageAddress(env.USUALBOT_DESKTOP_PAGE ?? '')
  }
}

/**
 * The Chromium options among `args`. Several hand the app to whoever starts it: reading its pages
 * (`--remote-debugging-port`), or running a program in its name, with its permissions
 * (`--gpu-launcher`). One dash is enough for Chromium. macOS's own (`-NSQuitAlwaysKeepsWindows`,
 * `-psn_0_1`) aren't any.
 */
export function chromiumOptions(args: string[]): string[] {
  return args.filter((arg) => /^--?(?!psn_)[a-z]/.test(arg)).map((arg) => arg.split('=')[0]!)
}
