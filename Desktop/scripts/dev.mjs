// `pnpm dev`: builds the web client and the app, then opens the app. `USUALBOT_DEMO=1 pnpm dev` opens
// it in demo mode, with its own data folder.
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { buildAll, desktopDir } from './build.mjs'
import { buildHelper } from './native.mjs'

buildAll()
buildHelper()
const electron = createRequire(import.meta.url)('electron')
const child = spawn(electron, ['.'], { cwd: desktopDir, stdio: 'inherit' })
child.on('exit', (code) => process.exit(code ?? 0))
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal))
