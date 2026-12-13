// `pnpm smoke`: starts the app in demo mode with its window hidden (it never shows, takes focus
// or notifies), in a data folder of its own, and drives the page over the DevTools protocol: the
// demo's Bots are listed, a chat opens, the page reaches its server and sockets, and the server
// refuses anything without this launch's secret. Then it quits the app it started, and only that.
// Not in CI: it needs macOS's window server.
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { request } from 'node:http'
import { createRequire } from 'node:module'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildAll, desktopDir } from './build.mjs'
import { cpuOver } from './cpu.mjs'

const deadline = (ms) => Date.now() + ms
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const results = []
function check(name, ok, detail = '') {
  results.push({ name, ok })
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`)
}

if (!process.argv.includes('--no-build')) buildAll()

const freePort = () =>
  new Promise((resolve, reject) => {
    const server = createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolve(port))
    })
  })

const dataDir = mkdtempSync(join(tmpdir(), 'usual-bot-desktop-smoke-'))
const debugPort = await freePort()
const electron = createRequire(import.meta.url)('electron')
const app = spawn(electron, ['.', `--remote-debugging-port=${debugPort}`, '--remote-allow-origins=*'], {
  cwd: desktopDir,
  env: { ...process.env, USUALBOT_DEMO: '1', USUALBOT_DESKTOP_HIDDEN: '1', USUALBOT_DESKTOP_DATA: dataDir },
  stdio: ['ignore', 'inherit', 'inherit']
})
const pid = app.pid
let exited = false
app.on('exit', () => (exited = true))
console.log(`Started Usual Bot Desktop (pid ${pid}) in demo mode, hidden, with data in ${dataDir}`)

async function quit() {
  // Only the process this script started.
  if (!exited) app.kill('SIGTERM')
  const until = deadline(10_000)
  while (!exited && Date.now() < until) await sleep(100)
  if (!exited) {
    console.log(`pid ${pid} didn’t quit in 10 s; stopping it.`)
    app.kill('SIGKILL')
  }
  rmSync(dataDir, { recursive: true, force: true })
}

/** The page's DevTools target, once the app has loaded it from its server. */
async function pageTarget() {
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
}

function connect(url) {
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
  return { opened, evaluate, close: () => socket.close() }
}

/** Waits until `expression` is true in the page. */
async function until(page, expression, ms = 30_000) {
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

/** A socket upgrade without the secret, as another program on the Mac would try. */
function upgradeWithoutSecret(origin) {
  return new Promise((resolve) => {
    const { hostname, port } = new URL(origin)
    const req = request({
      hostname,
      port,
      path: '/api/gateways/nope/ws',
      headers: { Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==' }
    })
    req.on('response', (response) => resolve(response.statusCode))
    req.on('upgrade', () => resolve(101))
    req.on('error', () => resolve('error'))
    req.end()
  })
}

let failed = false
let debugPage = null
try {
  const target = await pageTarget()
  const origin = new URL(target.url).origin
  check('the window loads the page from the app’s own server', true, origin)
  const page = connect(target.webSocketDebuggerUrl)
  await page.opened
  debugPage = page
  // Once the page's script has run: React has drawn into #root.
  await until(page, "document.readyState === 'complete' && !!document.getElementById('root')?.firstElementChild")

  check('the bridge is there, and only as the page’s', await page.evaluate("typeof window.usualBotDesktop === 'object' && typeof window.require === 'undefined' && typeof process === 'undefined'"))
  const marked = await page.evaluate("document.documentElement.className")
  check('the page knows it’s in the desktop app', marked.split(' ').includes('desktop-app'), `<html class="${marked}">`)

  const bots = await until(
    page,
    `(() => {
      const list = document.querySelector('nav[aria-label="Chat list"]')
      const rows = list ? [...list.querySelectorAll('button')].map((b) => (b.getAttribute('aria-label') || b.textContent || '').trim()).filter(Boolean) : []
      return rows.some((r) => r.startsWith('Ops')) ? rows : null
    })()`
  )
  check('the demo’s Bots are listed', bots.length > 1, `${bots.length} rows, e.g. ${bots.slice(0, 3).map((row) => row.split(',')[0]).join(', ')}`)
  // At 100% the lights cover 90 by 38 of the page (src/titleBar.ts): the list's buttons keep clear.
  const lights = await page.evaluate(`JSON.stringify({ top: getComputedStyle(document.documentElement).getPropertyValue('--desktop-lights-top'), sidebar: document.querySelector('aside[aria-label="Chats"]')?.getBoundingClientRect().width })`)
  const { top, sidebar } = JSON.parse(lights)
  check('the app tells the page where the traffic lights are', top === '38px' && sidebar >= 238, `top ${top}, sidebar ${sidebar} px`)

  await page.evaluate(`(() => {
    const list = document.querySelector('nav[aria-label="Chat list"]')
    const row = [...list.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') || b.textContent || '').trim().startsWith('Ops'))
    row.click()
    return true
  })()`)
  const opened = await until(page, `(() => {
    const chat = document.querySelector('main[aria-label="Ops"]')
    const box = chat && chat.querySelector('[role="textbox"], textarea')
    return chat && box ? location.pathname : null
  })()`)
  check('a chat opens', true, opened)

  check('the page reaches its server', (await page.evaluate("fetch('/api/app').then((r) => r.status)")) === 200)
  const socketClose = await page.evaluate(`new Promise((resolve) => {
    const socket = new WebSocket(location.origin.replace('http', 'ws') + '/api/gateways/nope/ws')
    socket.onclose = (event) => resolve(event.code)
    setTimeout(() => resolve('timeout'), 10000)
  })`)
  // Past the secret check, the server closes with its own code for a gateway it doesn't know; refused, it would be 1006.
  check('the page’s sockets carry the secret', socketClose === 4401 || socketClose === 4502, `closed with ${socketClose}`)

  const withoutSecret = await fetch(`${origin}/api/app`).then((response) => response.status)
  check('the server refuses a request without the secret', withoutSecret === 403, `HTTP ${withoutSecret}`)
  const pageWithoutSecret = await fetch(`${origin}/`).then((response) => response.status)
  check('…and the page itself', pageWithoutSecret === 403, `HTTP ${pageWithoutSecret}`)
  const wrongSecret = await fetch(`${origin}/api/app`, { headers: { cookie: `usualbot_desktop=${'0'.repeat(64)}` } }).then((response) => response.status)
  check('…and a wrong secret', wrongSecret === 403, `HTTP ${wrongSecret}`)
  const upgrade = await upgradeWithoutSecret(origin)
  check('…and a socket without it', upgrade === 403, `HTTP ${upgrade}`)

  // What it costs while nobody looks: the window is hidden, as after ⌘W or behind other windows.
  const visibility = await page.evaluate('document.visibilityState')
  check('the hidden window counts as hidden', visibility === 'hidden', visibility)
  const animating = await page.evaluate(`JSON.stringify(document.getAnimations().filter((a) => a.playState === 'running').map((a) => {
    const target = a.effect?.target
    const named = target?.closest?.('[aria-label],[title]')
    return (a.animationName ?? a.constructor.name) + ' on ' + (named?.getAttribute('aria-label') ?? named?.getAttribute('title') ?? String(target?.getAttribute?.('class') ?? '?'))
  }))`)
  console.log(`     running animations: ${animating}`)
  await sleep(3000)
  const idle = await cpuOver(pid, 15000)
  const parts = idle.each.filter((row) => row.percent >= 0.05).map((row) => `${row.name} ${row.percent.toFixed(1)}%`).join(', ')
  check('idle and hidden, it costs next to nothing', idle.total < 1, `${idle.total.toFixed(1)}% of a core over 15 s${parts ? `: ${parts}` : ''}`)

  page.close()
} catch (error) {
  failed = true
  console.error(`FAIL ${error instanceof Error ? error.message : error}`)
  if (debugPage) {
    // What the page shows, to see why.
    const seen = await debugPage.evaluate("JSON.stringify({ url: location.href, title: document.title, text: (document.body?.innerText ?? '').slice(0, 400) })").catch(() => null)
    if (seen) console.error(`The page: ${seen}`)
  }
} finally {
  await quit()
}
const passed = results.filter((result) => result.ok).length
failed ||= passed !== results.length
console.log(`${passed} of ${results.length} checks passed; the app (pid ${pid}) ${exited ? 'has quit' : 'is still running'}.`)
process.exit(failed ? 1 : 0)
