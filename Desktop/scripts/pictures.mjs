// `pnpm pictures [folder]`: takes the Mac app's pictures for the README and the guides, into
// docs/screenshots or `folder`. The app runs in its demo, never shown, with a data folder of its own,
// and quits after. `--no-build` takes them of what was built last.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { buildAll, desktopDir } from './build.mjs'
import { connect, freePort, launch, sleep, until } from './launch.mjs'

const folder = resolve(process.argv.slice(2).find((argument) => !argument.startsWith('--')) ?? join(desktopDir, '..', 'docs', 'screenshots'))
if (!process.argv.includes('--no-build')) buildAll()
mkdirSync(folder, { recursive: true })

/** macOS draws the traffic lights over the page (src/titleBar.ts), so a picture of the page has none. */
const lights = `(() => {
  document.getElementById('picture-lights')?.remove()
  const row = document.body.appendChild(Object.assign(document.createElement('div'), { id: 'picture-lights' }))
  row.style.cssText = 'position:fixed;left:20px;top:20px;display:flex;gap:10px;z-index:9999'
  for (const color of ['#ff5f57', '#febc2e', '#28c840']) row.appendChild(document.createElement('i')).style.cssText = 'width:14px;height:14px;border-radius:50%;background:' + color
  return true
})()`

async function size(page, width, height) {
  await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: false })
}
async function look(page) {
  await page.opened
  await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }, { name: 'prefers-reduced-motion', value: 'reduce' }] })
}
async function take(page, name) {
  // Pictures, avatars and the last of any movement.
  await sleep(1500)
  const { data } = await page.send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(join(folder, `${name}.png`), Buffer.from(data, 'base64'))
  console.log(name)
}

const press = (page, what) => until(page, `(() => { const found = ${what}; found?.click(); return Boolean(found) })()`, 10_000)
const row = (name) => `[...(document.querySelector('nav[aria-label="Chat list"]')?.querySelectorAll('button') ?? [])].find((b) => (b.getAttribute('aria-label') || b.textContent).trim().startsWith(${JSON.stringify(name)}))`
const button = (name) => `[...document.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') || b.textContent).trim().startsWith(${JSON.stringify(name)}))`
async function chat(page, name) {
  await press(page, row(name))
  await until(page, `!!document.querySelector('main[aria-label=${JSON.stringify(name)}]')`)
}

const inspectPort = await freePort()
const app = await launch('painting', [`--inspect=${inspectPort}`])
try {
  const page = connect((await app.target()).webSocketDebuggerUrl)
  await look(page)
  await size(page, 1100, 720)
  await until(page, "document.readyState === 'complete' && !!document.getElementById('root')?.firstElementChild")
  await until(page, `!!${row('Forge')}`)
  await page.evaluate(lights)

  await chat(page, 'Forge')
  await take(page, 'mac-approval')
  await chat(page, 'Atlas')
  await take(page, 'mac-side-question')
  await chat(page, 'Launch crew')
  await take(page, 'mac-room')
  await size(page, 1040, 720)
  await chat(page, 'Ledger')
  // It opens at the message left unread, marked for a moment.
  await press(page, button('Jump to latest message'))
  await sleep(2500)
  await take(page, 'mac-masked-prompts')
  await size(page, 1300, 720)
  await chat(page, 'Ops')
  await press(page, `document.querySelector('[data-slot="chat-name"]')`)
  await take(page, 'mac-profile')

  // The ⌥Space panel is a window of its own that only shows itself. This is the same page in one that
  // never does, told that it opened.
  const [{ webSocketDebuggerUrl }] = await (await fetch(`http://127.0.0.1:${inspectPort}/json/list`)).json()
  const main = connect(webSocketDebuggerUrl)
  await main.opened
  await main.evaluate(`(async () => {
    const { BrowserWindow } = process.getBuiltinModule('node:module').createRequire(${JSON.stringify(`${desktopDir}/`)})('electron')
    const [shown] = BrowserWindow.getAllWindows()
    const panel = new BrowserWindow({ show: false, width: 720, height: 550, paintWhenInitiallyHidden: true, webPreferences: { preload: ${JSON.stringify(join(desktopDir, 'out/Desktop/src/preload.cjs'))}, contextIsolation: true, sandbox: true, backgroundThrottling: false, additionalArguments: ['--usual-window=quick'] } })
    await panel.loadURL(new URL(shown.webContents.getURL()).origin + '/?quick')
    globalThis.panel = panel
  })()`)
  const targets = await (await fetch(`http://127.0.0.1:${app.debugPort}/json/list`)).json()
  const quick = connect(targets.find(({ url }) => url.endsWith('?quick')).webSocketDebuggerUrl)
  await look(quick)
  await size(quick, 720, 550)
  await sleep(500)
  await main.evaluate("globalThis.panel.webContents.send('desktop:panel', { front: null, key: '⌥Space' }), true")
  await until(quick, "document.documentElement.classList.contains('clear-window') && document.body.textContent.includes('Waiting on you')")
  await take(quick, 'mac-quick-message')
  // The app won't quit while someone's reading its main process.
  main.close()
} finally {
  await app.quit()
}
