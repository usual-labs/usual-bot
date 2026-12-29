/**
 * Whether iPhones need a new install for what changed since a commit: `node scripts/new-install.mjs
 * origin/main`. Screens go only to an install with the same native parts (`runtimeVersion` in app.json), so
 * this works out what Expo makes of those parts then and now. CI asks on every pull request that could
 * change them, and labels it.
 */
import { execFileSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const here = join(import.meta.dirname, '..')
const since = process.argv[2]
if (!since) throw new Error('Say since when: node scripts/new-install.mjs origin/main')

/** Each native part, by name, and what it is now. */
function partsOf(mobile) {
  const run = (...args) => execFileSync('pnpm', args, { cwd: mobile, encoding: 'utf8', maxBuffer: 1e8, stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, CI: '1', EXPO_NO_TELEMETRY: '1' } })
  if (mobile !== here) run('install', '--frozen-lockfile')
  const { sources } = JSON.parse(run('exec', 'expo-updates', 'fingerprint:generate', '--platform', 'ios').trim().split('\n').at(-1))
  return new Map(sources.filter(({ hash }) => hash !== null).map(({ id, filePath, hash }) => [id ?? filePath, hash]))
}

const work = mkdtempSync(join(tmpdir(), 'usual-bot-before-'))
let changed
try {
  execFileSync('git', ['worktree', 'add', '--quiet', '--detach', join(work, 'usual-bot'), since], { cwd: here })
  const before = join(work, 'usual-bot', 'Mobile')
  if (existsSync(join(before, 'package.json'))) {
    const [then, now] = [partsOf(before), partsOf(here)]
    changed = [...new Set([...then.keys(), ...now.keys()])].filter((part) => then.get(part) !== now.get(part))
  } else changed = ['the whole app']
} finally {
  execFileSync('git', ['worktree', 'remove', '--force', join(work, 'usual-bot')], { cwd: here })
  rmSync(work, { recursive: true, force: true })
}
console.log(changed.length === 0 ? 'iPhones that have the app get this without a new install.' : `iPhones need a new TestFlight build before they get this, or anything after it. What changed in the native parts: ${changed.join(', ')}.`)
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `needed=${changed.length > 0}\n`)
