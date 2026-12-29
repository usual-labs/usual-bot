// Builds what the app runs: the web client (Web/: the page and its server) and the app itself.
// At low priority where macOS has `taskpolicy`, as the repository's scripts do: the developer's
// Hermes gateway may share this Mac.
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const desktopDir = join(dirname(fileURLToPath(import.meta.url)), '..')
export const webDir = join(desktopDir, '..', 'Web')

export function run(command, args, cwd, env = process.env) {
  const low = process.platform === 'darwin' && existsSync('/usr/sbin/taskpolicy')
  const result = spawnSync(low ? '/usr/sbin/taskpolicy' : command, low ? ['-c', 'utility', command, ...args] : args, { cwd, env, stdio: 'inherit' })
  if (result.status !== 0) {
    console.error(`${command} ${args.join(' ')} failed in ${cwd}.`)
    process.exit(result.status ?? 1)
  }
}

export function buildAll() {
  if (!existsSync(join(webDir, 'node_modules'))) run('pnpm', ['install', '--frozen-lockfile'], webDir)
  run('pnpm', ['build'], webDir)
  run('pnpm', ['build'], desktopDir)
}
