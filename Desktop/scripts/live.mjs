// `pnpm live`: the app with its screens from Vite, so a change in Web/src shows in the open window
// as you save it. `USUALBOT_DEMO=1 pnpm live` does it in demo mode, with its own data folder.
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { createServer } from 'node:net'
import { buildAll, desktopDir, webDir } from './build.mjs'
import { buildHelper } from './native.mjs'

const isFree = (port) =>
  new Promise((resolve) => {
    const probe = createServer()
    probe.once('error', () => resolve(false))
    probe.listen(port, '127.0.0.1', () => probe.close(() => resolve(true)))
  })

let port = Number(process.env.USUALBOT_PAGE_PORT ?? 5173)
// Another thread's server may have it: each gets its own.
while (!(await isFree(port))) port += 1

// The app's own server and its page, for `/api` and for View ▸ Load Screens From ▸ This App.
buildAll()
buildHelper()
const page = spawn('pnpm', ['exec', 'vite', '--host', '127.0.0.1'], { cwd: webDir, env: { ...process.env, USUALBOT_PAGE_PORT: String(port) }, stdio: 'inherit' })
const electron = createRequire(import.meta.url)('electron')
const child = spawn(electron, ['.'], { cwd: desktopDir, env: { ...process.env, USUALBOT_DESKTOP_PAGE: `http://127.0.0.1:${port}` }, stdio: 'inherit' })
child.on('exit', (code) => {
  page.kill('SIGTERM')
  process.exit(code ?? 0)
})
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal))
