import { timingSafeEqual } from 'node:crypto'
import { desktopCookie, type DesktopServerMessage } from '../shared/desktop.js'
import { CodecError, type StateCodec } from './state.js'

/**
 * The Mac app (`Desktop/`) runs this server in an Electron utility process. Then the port
 * on 127.0.0.1 must answer only the app's own window, not every program on the Mac: the app makes a
 * secret at each launch, hands it here over `parentPort` (never the environment, which `ps` shows)
 * and sets it as a cookie in its window's session. Everything else is refused, the page included.
 * `pnpm dev` runs the server without the app: `USUALBOT_DESKTOP` isn't set, and nothing here runs.
 */

interface ParentPort {
  postMessage(message: DesktopServerMessage): void
  on(event: 'message', listener: (event: { data: DesktopServerMessage }) => void): void
}

const parent = (process as { parentPort?: ParentPort }).parentPort ?? null
let secret: string | null = null
let port: number | null = null
let nextId = 1
const waiting = new Map<number, { resolve: (text: string) => void; reject: (error: Error) => void }>()

export const isDesktop = process.env.USUALBOT_DESKTOP === '1' && parent !== null

if (isDesktop) {
  parent!.on('message', ({ data }) => {
    if (data.type === 'secret') {
      secret = data.secret
      announce()
    }
    if (data.type === 'sealed' || data.type === 'opened') {
      const pending = waiting.get(data.id)
      waiting.delete(data.id)
      if (data.error !== undefined || data.text === undefined) pending?.reject(new CodecError(data.reason ?? 'unreadable', data.error ?? 'The app couldn’t read the Keychain.'))
      else pending?.resolve(data.text)
    }
  })
}

/** Whether a request carries this launch's secret. Without one set yet, nothing does. */
export function carriesSecret(cookieHeader: string | undefined | null, expected: string | null = secret): boolean {
  if (!expected) return false
  const sent = cookieValue(cookieHeader ?? '', desktopCookie)
  if (sent === null) return false
  const a = Buffer.from(sent)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

export function cookieValue(header: string, name: string): string | null {
  for (const part of header.split(';')) {
    const at = part.indexOf('=')
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim()
  }
  return null
}

/**
 * Tells the app the port (`PORT=0` lets the system pick a free one) once both are true: it's
 * listening, and it holds the secret, so the app's first request can't come too early.
 */
export function reportListening(listeningOn: number) {
  port = listeningOn
  announce()
}

function announce() {
  if (isDesktop && port !== null && secret !== null) parent!.postMessage({ type: 'listening', port })
}

function ask(type: 'seal' | 'open', text: string): Promise<string> {
  const id = nextId++
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject })
    parent!.postMessage({ type, id, text })
  })
}

/** Sign-ins sealed with the Keychain by the app (Electron's `safeStorage` lives in its main process). */
export const desktopCodec: StateCodec | undefined =
  isDesktop && process.env.USUALBOT_DESKTOP_SEAL === '1' ? { seal: (text) => ask('seal', text), open: (text) => ask('open', text) } : undefined
