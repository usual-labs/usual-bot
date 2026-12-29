/** The app's requests, through the built-in Tailscale when they're for the tailnet. Loaded after `globals.ts`, whose storage it reads. */
import { goesThrough, tailnetFetch } from './tailnet'

const phones = globalThis.fetch
globalThis.fetch = (input, init) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
  return goesThrough(url) ? tailnetFetch(url, init) : phones(input, init)
}
