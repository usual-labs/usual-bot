// The smoke test's way in: starts the app in demo mode with its window hidden, in a data folder of
// its own, and reaches its page over the DevTools protocol. Stops only the process it started.
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { desktopDir } from './build.mjs'

const deadline = (ms) => Date.now() + ms
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

export const freePort = () =>
  new Promise((resolve, reject) => {
    const server = createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolve(port))
    })
  })

/**
 * `hidden`: never shown, and the page knows it's hidden. `painting`: never shown either, but the
 * page draws as it would in a window behind others (`USUALBOT_DESKTOP_HIDDEN=painting`). `args` are
 * Electron's own.
 */
export async function launch(mode, args = []) {
  const dataDir = mkdtempSync(join(tmpdir(), 'usual-bot-desktop-smoke-'))
  const debugPort = await freePort()
  const electron = createRequire(import.meta.url)('electron')
  const app = spawn(electron, [...args, '.', `--remote-debugging-port=${debugPort}`, '--remote-allow-origins=*'], {
    cwd: desktopDir,
    env: { ...process.env, USUALBOT_DEMO: '1', USUALBOT_DESKTOP_HIDDEN: mode === 'painting' ? 'painting' : '1', USUALBOT_DESKTOP_DATA: dataDir },
    stdio: ['ignore', 'inherit', 'inherit']
  })
  let exited = false
  app.on('exit', () => (exited = true))
  console.log(`Started Usual Bot (pid ${app.pid}) in demo mode, ${mode}, with data in ${dataDir}`)

  return {
    pid: app.pid,
    debugPort,
    get exited() {
      return exited
    },
    /** The page's DevTools target, once the app has loaded it from its server. */
    async target() {
      const until = deadline(60_000)
      while (Date.now() < until && !exited) {
        try {
          const targets = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json()
          const page = targets.find((target) => target.type === 'page' && /^http:\/\/127\.0\.0\.1:\d+\//.test(target.url))
          if (page) return page
        } catch {
          // Not up yet.
        }
        await sleep(250)
      }
      throw new Error('The app’s window never loaded the page.')
    },
    async quit() {
      // Only the process this script started.
      if (!exited) app.kill('SIGTERM')
      const until = deadline(10_000)
      while (!exited && Date.now() < until) await sleep(100)
      if (!exited) {
        console.log(`pid ${app.pid} didn’t quit in 10 s; stopping it.`)
        app.kill('SIGKILL')
      }
      rmSync(dataDir, { recursive: true, force: true })
    }
  }
}

export function connect(url) {
  const socket = new WebSocket(url)
  let id = 0
  const waiting = new Map()
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data)
    const pending = waiting.get(message.id)
    if (!pending) return
    waiting.delete(message.id)
    if (message.error) pending.reject(new Error(message.error.message))
    else pending.resolve(message.result)
  })
  const opened = new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true })
    socket.addEventListener('error', () => reject(new Error('Couldn’t reach the page over DevTools.')), { once: true })
  })
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const messageId = ++id
      waiting.set(messageId, { resolve, reject })
      socket.send(JSON.stringify({ id: messageId, method, params }))
    })
  /** Runs `expression` in the page and gives back its value. */
  const evaluate = async (expression) => {
    const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text)
    return result.result.value
  }
  return { opened, send, evaluate, close: () => socket.close() }
}

/** Waits until `expression` is true in the page. */
export async function until(page, expression, ms = 30_000) {
  const end = deadline(ms)
  let last
  while (Date.now() < end) {
    try {
      last = await page.evaluate(expression)
      if (last) return last
    } catch (error) {
      last = error.message
    }
    await sleep(250)
  }
  throw new Error(`Timed out waiting for: ${expression} (last: ${JSON.stringify(last)})`)
}

/** The page's running animations, named by what they're on. */
export const runningAnimations = `JSON.stringify(document.getAnimations().filter((a) => a.playState === 'running').map((a) => {
  const target = a.effect?.target
  const named = target?.closest?.('[aria-label],[title]')
  return (a.animationName ?? a.constructor.name) + ' on ' + (named?.getAttribute('aria-label') ?? named?.getAttribute('title') ?? String(target?.getAttribute?.('class') ?? '?'))
}))`
