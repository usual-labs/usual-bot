/** What the shared logic takes from a browser and React Native lacks. Loaded before everything else (index.ts). */
import * as Crypto from 'expo-crypto'
import { deviceLanguage } from './device'
import './intl'
import { KeptText } from './keptText'
import { numbers } from '../pages/made/numbers'

const root = globalThis as Record<string, unknown>

root.__APP_VERSION__ = numbers.version
root.__PLUGIN_VERSION__ = numbers.plugin.version
root.__PLUGIN_REF__ = numbers.plugin.ref ?? ''

root.crypto ??= {
  getRandomValues: Crypto.getRandomValues,
  randomUUID: Crypto.randomUUID,
  subtle: { digest: (algorithm: Crypto.CryptoDigestAlgorithm, data: BufferSource) => Crypto.digest(algorithm, data) }
}

// `local` in Web/src/lib/storage.ts: drafts, messages waiting to send, the chat you had open.
root.localStorage ??= new KeptText('local.json')

// What Read Aloud speaks and calls answer in, unless you choose another.
const page = (root.navigator ??= {}) as { language?: string }
page.language ??= deviceLanguage()

// iOS gives several cookies as one header; only a comma before a name parts two of them.
const headers = Headers.prototype as unknown as { getSetCookie?: () => string[] }
headers.getSetCookie ??= function (this: Headers) {
  return this.get('set-cookie')?.split(/,\s*(?=[^;,\s=]+=)/) ?? []
}
