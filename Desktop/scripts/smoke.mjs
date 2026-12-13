// `pnpm smoke`: starts the app in demo mode with its window hidden (it never shows, takes focus
// or notifies), in a data folder of its own, and drives the page over the DevTools protocol: the
// demo's Bots are listed, a chat opens, the page reaches its server and sockets, and the server
// refuses anything without this launch's secret, and the hidden app costs next to nothing. A
// second launch, never shown but drawing, measures a window behind others while a Bot works. It
// quits only the apps it started. Not in CI: it needs macOS's window server.
import { request } from 'node:http'
import { buildAll } from './build.mjs'
import { checkCorners } from './corner.mjs'
import { cpuOver } from './cpu.mjs'
import { connect, launch, runningAnimations, sleep, until } from './launch.mjs'

const results = []
function check(name, ok, detail = '') {
  results.push({ name, ok })
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`)
}

if (!process.argv.includes('--no-build')) buildAll()

const app = await launch('hidden')
const { pid } = app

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

/** Opens the demo's Ops, who is always at work: a ring in the sidebar and the chat, and spinners. */
async function openOps(page) {
  await until(page, `[...(document.querySelector('nav[aria-label="Chat list"]')?.querySelectorAll('button') ?? [])].some((b) => (b.getAttribute('aria-label') || '').startsWith('Ops'))`)
  await page.evaluate(`(() => {
    const list = document.querySelector('nav[aria-label="Chat list"]')
    const row = [...list.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') || b.textContent || '').trim().startsWith('Ops'))
    row.click()
    return true
  })()`)
  return until(page, `(() => {
    const chat = document.querySelector('main[aria-label="Ops"]')
    const box = chat && chat.querySelector('[role="textbox"], textarea')
    return chat && box ? location.pathname : null
  })()`)
}

/**
 * What a window you can see costs while a Bot works, measured in a second launch that is never
 * shown but draws as a window behind others does. Behind others, the loops hold still; in front
 * (focus emulated) they move, and that costs what Chromium's 60 frames a second cost. Then no
 * control sits under the traffic lights in any view (corner.mjs).
 */
async function shownBehind() {
  const shown = await launch('painting')
  try {
    const page = connect((await shown.target()).webSocketDebuggerUrl)
    await page.opened
    await until(page, "document.readyState === 'complete' && !!document.getElementById('root')?.firstElementChild")
    await openOps(page)
    const seen = JSON.parse(await page.evaluate("JSON.stringify({ visibility: document.visibilityState, focused: document.hasFocus() })"))
    check('a window behind others counts as seen, not in use', seen.visibility === 'visible' && !seen.focused, `${seen.visibility}, ${seen.focused ? 'focused' : 'not focused'}`)
    const still = await page.evaluate(runningAnimations)
    check('…and holds its working ring and spinners still', still === '[]', `running: ${still}`)
    await sleep(3000)
    const behind = await cpuOver(shown.pid, 15000)
    const parts = behind.each.filter((row) => row.percent >= 0.05).map((row) => `${row.name} ${row.percent.toFixed(1)}%`).join(', ')
    check('behind other windows, with Ops working, it costs little', behind.total < 3, `${behind.total.toFixed(1)}% of a core over 15 s: ${parts}`)

    await page.send('Emulation.setFocusEmulationEnabled', { enabled: true })
    await page.evaluate("window.dispatchEvent(new Event('focus')), true")
    const moving = JSON.parse(await page.evaluate(runningAnimations))
    check('in front, they move again', moving.length > 0, `${moving.length} running`)
    await sleep(2000)
    const front = await cpuOver(shown.pid, 15000)
    console.log(`     in front, with Ops working: ${front.total.toFixed(1)}% of a core (Chromium drawing 60 frames a second; not a check)`)

    // Last, and here: it loads the page many times, which the measures above mustn't see, and a
    // chat's pictures load only in a window that draws.
    await checkCorners(page, check)
    page.close()
  } finally {
    await shown.quit()
  }
}

let failed = false
let debugPage = null
try {
  const target = await app.target()
  const origin = new URL(target.url).origin
  check('the window loads the page from the app’s own server', true, origin)
  const page = connect(target.webSocketDebuggerUrl)
  await page.opened
  debugPage = page
  // Once the page's script has run: React has drawn into #root.
  await until(page, "document.readyState === 'complete' && !!document.getElementById('root')?.firstElementChild")

  check('the bridge is there, and only as the page’s', await page.evaluate("typeof window.usualBotDesktop === 'object' && typeof window.require === 'undefined' && typeof process === 'undefined'"))
  // The demo keeps no sign-ins: nothing waits on the Keychain, and the page shows no notice for it.
  const keychain = await page.evaluate("window.usualBotDesktop.keychainWaiting().then((waiting) => String(waiting) + ' ' + !!document.querySelector('#keychain-wait-title'))")
  check('the demo never waits on the Keychain', keychain === 'false false', keychain)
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

  const opened = await openOps(page)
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
  const animating = await page.evaluate(runningAnimations)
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
  await app.quit()
}
if (!failed) {
  try {
    await shownBehind()
  } catch (error) {
    failed = true
    console.error(`FAIL ${error instanceof Error ? error.message : error}`)
  }
}
const passed = results.filter((result) => result.ok).length
failed ||= passed !== results.length
console.log(`${passed} of ${results.length} checks passed; the app (pid ${pid}) ${app.exited ? 'has quit' : 'is still running'}, as has any second launch.`)
process.exit(failed ? 1 : 0)
