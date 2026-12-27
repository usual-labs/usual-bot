/** What the shared logic takes from a browser and React Native lacks. Loaded before everything else (index.ts). */
import * as Crypto from 'expo-crypto'
import './intl'
import { KeptText } from './keptText'

const root = globalThis as Record<string, unknown>

root.crypto ??= {
  getRandomValues: Crypto.getRandomValues,
  randomUUID: Crypto.randomUUID,
  subtle: { digest: (algorithm: Crypto.CryptoDigestAlgorithm, data: BufferSource) => Crypto.digest(algorithm, data) }
}

// `local` in Web/src/lib/storage.ts: drafts, messages waiting to send, the chat you had open.
root.localStorage ??= new KeptText('local.json')

// iOS gives several cookies as one header; only a comma before a name parts two of them.
const headers = Headers.prototype as unknown as { getSetCookie?: () => string[] }
headers.getSetCookie ??= function (this: Headers) {
  return this.get('set-cookie')?.split(/,\s*(?=[^;,\s=]+=)/) ?? []
}


// The language you read in, which the web's voice settings ask the browser for.
const { navigator } = globalThis as { navigator?: { language?: string } }
if (navigator && !navigator.language) Object.defineProperty(navigator, 'language', { value: Intl.DateTimeFormat().resolvedOptions().locale, configurable: true })
