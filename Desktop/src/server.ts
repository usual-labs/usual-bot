import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { safeStorage, utilityProcess, type UtilityProcess } from 'electron'
import type { DesktopServerMessage } from '../../Web/shared/desktop.js'

/**
 * The web client's own server (Web/server, as built into `dist-server`), run unchanged in an
 * Electron utility process on a loopback port the system picks. It's told this launch's secret over
 * `parentPort`, and refuses every request without it (Web/server/desktop.ts).
 */
export interface RunningServer {
  origin: string
  secret: string
  process: UtilityProcess
}

export interface ServerOptions {
  /** Web/, or the copy inside the packaged app: `dist/` and `dist-server/` in it. */
  webDir: string
  dataDir: string
  demo: boolean
  /** Seal the saved sign-ins with the Keychain (`safeStorage`). */
  seal: boolean
  onExit: (code: number) => void
}

export function webBuilt(webDir: string): boolean {
  return existsSync(join(webDir, 'dist-server', 'server', 'node.js')) && existsSync(join(webDir, 'dist', 'index.html'))
}

export function startServer(options: ServerOptions): Promise<RunningServer> {
  const secret = randomBytes(32).toString('hex')
  // Only what the server needs, so nothing from the shell that started the app (USUALBOT_HOSTS…) leaks in.
  const env: Record<string, string> = {
    PATH: process.env.PATH ?? '/usr/bin:/bin',
    HOME: process.env.HOME ?? '',
    TMPDIR: process.env.TMPDIR ?? '/tmp',
    LANG: process.env.LANG ?? 'en_US.UTF-8',
    NODE_ENV: 'production',
    PORT: '0',
    HOST: '127.0.0.1',
    USUALBOT_DATA: options.dataDir,
    USUALBOT_STATIC: join(options.webDir, 'dist'),
    USUALBOT_DESKTOP: '1'
  }
  if (options.demo) env.USUALBOT_DEMO = '1'
  if (options.seal) env.USUALBOT_DESKTOP_SEAL = '1'

  const child = utilityProcess.fork(join(options.webDir, 'dist-server', 'server', 'node.js'), [], {
    cwd: options.webDir,
    env,
    serviceName: 'Usual Bot Desktop Server',
    stdio: 'inherit'
  })

  return new Promise((resolve, reject) => {
    let listening = false
    const send = (message: DesktopServerMessage) => child.postMessage(message)
    child.on('message', (message: DesktopServerMessage) => {
      if (message.type === 'listening' && !listening) {
        listening = true
        resolve({ origin: `http://127.0.0.1:${message.port}`, secret, process: child })
      } else if (message.type === 'seal' || message.type === 'open') {
        try {
          const text =
            message.type === 'seal' ? safeStorage.encryptString(message.text).toString('base64') : safeStorage.decryptString(Buffer.from(message.text, 'base64'))
          send({ type: message.type === 'seal' ? 'sealed' : 'opened', id: message.id, text })
        } catch (error) {
          send({ type: message.type === 'seal' ? 'sealed' : 'opened', id: message.id, error: error instanceof Error ? error.message : String(error) })
        }
      }
    })
    child.on('exit', (code) => {
      if (!listening) reject(new Error(`The server stopped before it started (exit code ${code}).`))
      else options.onExit(code)
    })
    // The server says it's listening only once it holds the secret (Web/server/desktop.ts).
    child.once('spawn', () => send({ type: 'secret', secret }))
  })
}
