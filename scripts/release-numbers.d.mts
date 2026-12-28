/** For `Web/vite.config.ts`, which is type-checked. */
export function releaseNumbers(root?: string, env?: Record<string, string | undefined>): {
  version: string
  build: string | null
  plugin: { version: string; ref: string | null }
}
