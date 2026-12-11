/**
 * Where features add their own demo state (routines, skills, files, transcripts…), as the Mac's
 * `showWorkDemo` fills its lists. A feature calls `registerDemo` from its own `src/demo/<feature>.ts`
 * and that file is imported from `src/demo/index.ts`, so the demo shows it from the first paint.
 * Each extension runs on every demo gateway model as it's shown (switching rebuilds it).
 */
import type { GatewayModel } from '@/model/gateway/GatewayModel'

/** Which made-up gateway is being shown. */
export type DemoScene = 'work' | 'home'

export interface DemoContext {
  scene: DemoScene
  /** The demo's clock: every "minutes ago" counts back from it. */
  now: number
  /** Minutes before `now`, in ms since 1970. */
  ago(minutes: number): number
  /** The page's query, for the demo's switches (`?demo-link-down`, `?demo-no-network`, `?demo-plugin-update`). */
  flags: URLSearchParams
}

export type DemoExtension = (model: GatewayModel, context: DemoContext) => void

const extensions: DemoExtension[] = []

export function registerDemo(extension: DemoExtension) {
  extensions.push(extension)
}

/** @internal Runs every extension on a demo gateway model. */
export function applyDemoExtensions(model: GatewayModel, context: DemoContext) {
  for (const extension of extensions) {
    try {
      extension(model, context)
    } catch (error) {
      console.error('[usual-bot] A demo extension failed', error)
    }
  }
}
