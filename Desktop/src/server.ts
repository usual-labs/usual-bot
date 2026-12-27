import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { utilityProcess, type UtilityProcess } from 'electron'
import { type Keychain, KeychainError } from './keychain.js'
import type { DesktopServerMessage } from '../../Web/shared/desktop.js'
import { watch } from '../../Web/src/model/watch/watch.js'
import { printed } from './watch/logFile.js'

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
  /** Seals the saved sign-ins (`keychain.ts`); none in the demo and the smoke test. */
  keychain: Keychain | null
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
  if (options.keychain) env.USUALBOT_DESKTOP_SEAL = '1'

  const child = utilityProcess.fork(join(options.webDir, 'dist-server', 'server', 'node.js'), [], {
    cwd: options.webDir,
    env,
    serviceName: 'Usual Bot Desktop Server',
    stdio: 'pipe'
  })
  // Still in the terminal, as before, and in the trials' log without its addresses.
  for (const [name, stream, terminal] of [
    ['server.out', child.stdout, process.stdout],
    ['server.err', child.stderr, process.stderr]
  ] as const) {
    stream?.on('data', (data: Buffer) => {
      terminal.write(data)
      for (const words of printed(data.toString())) watch(name, { words })
    })
  }

  return new Promise((resolve, reject) => {
    let listening = false
    const send = (message: DesktopServerMessage) => child.postMessage(message)
    // An answer can come after the server stopped (Quit while macOS was asking).
    const reply = (message: DesktopServerMessage) => {
      try {
        send(message)
      } catch {
        // Nobody left to tell.
      }
    }
    child.on('message', (message: DesktopServerMessage) => {
      if (message.type === 'listening' && !listening) {
        listening = true
        resolve({ origin: `http://127.0.0.1:${message.port}`, secret, process: child })
      } else if ((message.type === 'seal' || message.type === 'open') && options.keychain) {
        const answer = message.type === 'seal' ? 'sealed' : 'opened'
        const keychain = options.keychain
        // Never awaited here: the main process stays free while macOS asks (keychain.ts).
        void (message.type === 'seal' ? keychain.seal(message.text) : keychain.open(message.text)).then(
          (text) => reply({ type: answer, id: message.id, text }),
          (error: unknown) =>
            reply({
              type: answer,
              id: message.id,
              error: error instanceof Error ? error.message : String(error),
              reason: error instanceof KeychainError ? error.reason : 'unreadable'
            })
        )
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
