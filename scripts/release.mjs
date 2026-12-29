/**
 * Releases Usual Bot: the newest commit on `main`, under one number, to the iPhone (TestFlight) and the
 * Mac (a download on GitHub, which every Mac with the app then updates itself to). The same script on a
 * laptop and behind GitHub's Release button. docs/guides/releasing.md has what each needs once.
 *
 *   node scripts/release.mjs                    both apps
 *   node scripts/release.mjs iphone | mac       only that one
 *   node scripts/release.mjs 0.24.0             what's still missing of 0.24.0: it stopped halfway, or
 *                                               another machine did the rest
 *   --check                                     says what it would do and what's missing here; makes nothing
 *   --words="Faster chat list"                  what's new, in place of the changelog's headlines
 *
 * It builds in a folder of its own, so nothing unfinished in your checkout goes out. What's done is kept
 * on GitHub, on the commit: its number as a tag (scripts/release-numbers.mjs) and each app as a status.
 * What this machine needs comes from the environment, or `~/.config/usual-bot/release.env`.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const repository = 'usual-labs/usual-bot'
const apps = { iphone: 'iPhone', mac: 'Mac' }
const statusOf = (app) => `release/${app}`

/** Something to say in plain words, without a stack trace. */
class Problem extends Error {}

/** What the command line asks for. */
export function asked(args) {
  const request = { version: null, only: null, isCheck: false, words: null }
  for (const arg of args) {
    if (arg === '--check') request.isCheck = true
    else if (arg.startsWith('--words=') && arg.length > 8) request.words = arg.slice(8).trim()
    else if (arg in apps && !request.only) request.only = arg
    else if (/^\d+\.\d+\.\d+$/.test(arg) && !request.version) request.version = arg
    else throw new Problem(`${arg} isn’t something this knows. Usage: node scripts/release.mjs [version] [iphone | mac] [--check] [--words="…"]`)
  }
  return request
}

/** `NAME=value` lines. What the environment has already wins. */
export function settingsIn(text, env) {
  const said = [...text.matchAll(/^\s*([A-Z][A-Z0-9_]*)=(.*)$/gm)].map(([, name, value]) => [name, value.trim().replace(/^(["'])(.*)\1$/, '$2')])
  return { ...Object.fromEntries(said), ...env }
}

/** The changelog's headlines as the one line the Mac's update card has room for. */
export const cardWords = (headlines) =>
  headlines
    .split('\n')
    .flatMap((line) => (line.startsWith('• ') ? [line.slice(2).trim()] : []))
    .join(' ') || 'Bug fixes and improvements'

/** The Developer ID certificates in a `security find-identity` list, by SHA-1. */
export const developerIDs = (list) => [...list.matchAll(/^\s*\d+\)\s+([0-9A-F]{40})\s+"(Developer ID Application: .+)"$/gm)].map(([, sha1, name]) => ({ sha1, name }))

// Builds share the Mac with the developer's gateway (scripts/low-priority.sh).
const isShared = process.platform === 'darwin' && !process.env.CI && !process.env.USUALBOT_FULL_SPEED

function main(request, settings) {
  const env = { ...settings, CI: settings.CI ?? '', EXPO_NO_TELEMETRY: '1' }
  if (!env.CI) delete env.CI
  const ask = (command, args, options = {}) => spawnSync(command, args, { cwd: root, env, encoding: 'utf8', maxBuffer: 1e8, ...options })
  const answer = (command, args, options) => {
    const { status, stdout, stderr, error } = ask(command, args, options)
    if (status !== 0) throw new Problem(`${command} ${args.slice(0, 2).join(' ')} failed.\n${stderr || stdout || error?.message}`)
    return stdout.trim()
  }

  answer('git', ['fetch', '--quiet', 'origin', '+refs/heads/main:refs/remotes/origin/main', ...(request.version ? [`refs/tags/v${request.version}:refs/tags/v${request.version}`] : [])])
  const commit = answer('git', ['rev-parse', request.version ? `v${request.version}^{commit}` : 'origin/main'])
  const finished = answer('gh', ['api', `repos/${repository}/commits/${commit}/status`, '--jq', '.statuses[] | select(.state == "success") | .context']).split('\n')
  const wanted = request.only ? [request.only] : Object.keys(apps)
  const todo = wanted.filter((app) => !finished.includes(statusOf(app)))
  for (const app of wanted) if (!todo.includes(app)) console.log(`${apps[app]}: ${commit.slice(0, 8)} is out already.`)
  if (todo.length === 0) return 0

  const missing = todo.flatMap((app) => needs[app](env, ask))
  if (missing.length > 0) {
    console.error(`Missing on this machine:\n${missing.map((line) => `- ${line}`).join('\n')}`)
    if (!request.isCheck) throw new Problem(`Nothing was released.${request.only ? '' : ' One app can go first: node scripts/release.mjs iphone, or mac.'}`)
  }

  const folder = mkdtempSync(join(tmpdir(), 'usual-bot-release-'))
  const work = join(folder, 'usual-bot')
  /** A step in the release's own folder, shown as it goes. */
  const step = (command, args, options = {}) => {
    const [first, ...rest] = isShared ? ['taskpolicy', '-c', 'utility', command, ...args] : [command, ...args]
    const { status } = spawnSync(first, rest, { cwd: work, env, stdio: 'inherit', ...options })
    if (status !== 0) throw new Problem(`${[command === process.execPath ? 'node' : command, ...args.slice(0, 2)].join(' ')} failed.`)
  }
  try {
    answer('git', ['worktree', 'add', '--quiet', '--detach', work, commit])
    step(process.execPath, ['scripts/release-numbers.mjs', ...(request.isCheck ? ['--dry-run'] : [])])
    const headlines = request.words ?? newSince(work, answer, ['--what-to-test'])
    console.log(headlines)
    if (request.isCheck) {
      console.log(`Would release for ${todo.map((app) => apps[app]).join(' and ')}, from ${commit.slice(0, 8)}. Nothing was made.`)
      return missing.length > 0 ? 1 : 0
    }

    const { version, build } = numbersIn(work, answer)
    const failed = []
    for (const app of todo) {
      try {
        make[app]({ headlines, words: request.words ?? cardWords(headlines), folder, work, step, answer })
        const kept = ask('gh', ['api', `repos/${repository}/statuses/${commit}`, '-f', 'state=success', '-f', `context=${statusOf(app)}`, '-f', `description=Usual Bot ${version} (${build})`])
        if (kept.status !== 0) console.error(`GitHub didn’t note that the ${apps[app]} is done, so finishing ${version} later would do it again.\n${kept.stderr}`)
      } catch (error) {
        if (!(error instanceof Problem)) throw error
        failed.push(app)
        console.error(error.message)
      }
    }
    // The internal group has it from here. Apple looks at it before outside testers do.
    let isWaiting = false
    if (todo.includes('iphone') && !failed.includes('iphone')) {
      const { status, stderr } = ask('gh', ['workflow', 'run', 'beta-review.yml', '--repo', repository, '--ref', 'main', '-f', `build=${build}`, '-f', 'platforms=iphone', '-f', 'submit=true', '-f', `what_to_test=${headlines}`])
      isWaiting = status !== 0
      if (isWaiting) console.error(`Outside testers don’t have it yet: run the Beta Review workflow on GitHub for build ${build}, with Submit on.\n${stderr}`)
    }
    for (const app of todo) console.log(`${apps[app]}: ${failed.includes(app) ? `not released. Finish it, here or on another machine: node scripts/release.mjs ${version} ${app}` : `Usual Bot ${version} (${build}) is out.`}`)
    return failed.length > 0 || isWaiting ? 1 : 0
  } finally {
    ask('git', ['worktree', 'remove', '--force', work])
    rmSync(folder, { recursive: true, force: true })
  }
}

/** The pull requests' changelog since the release before this one: this one has its tag already. */
function newSince(work, answer, args = []) {
  const [before] = answer('git', ['describe', '--tags', '--abbrev=0', '--match', 'v[0-9]*', 'HEAD^'], { cwd: work }).split('\n')
  return answer('scripts/changelog.sh', ['--since', before, ...args], { cwd: work })
}

function numbersIn(work, answer) {
  const module = pathToFileURL(join(work, 'scripts', 'release-numbers.mjs')).href
  return JSON.parse(answer(process.execPath, ['--input-type=module', '-e', `import { releaseNumbers } from ${JSON.stringify(module)}; console.log(JSON.stringify(releaseNumbers()))`]))
}

/** What each app needs from this machine and doesn't have. Asked before a number is taken. */
const needs = {
  iphone: (env) => [
    ...(env.DEVELOPMENT_TEAM ? [] : ['DEVELOPMENT_TEAM: the Apple team’s ID.']),
    ...(!env.APP_STORE_CONNECT_KEY_PATH || existsSync(env.APP_STORE_CONNECT_KEY_PATH) ? [] : ['APP_STORE_CONNECT_KEY_PATH: there’s no App Store Connect key there.'])
  ],
  mac(env, ask) {
    const missing = []
    const found = developerIDs(ask('security', ['find-identity', '-v', '-p', 'codesigning']).stdout ?? '')
    const chosen = env.USUALBOT_DESKTOP_SIGN ? found.filter(({ sha1, name }) => [sha1.toLowerCase(), name.toLowerCase()].some((known) => known.includes(env.USUALBOT_DESKTOP_SIGN.toLowerCase()))) : found
    if (chosen.length === 1) env.USUALBOT_DESKTOP_SIGN = chosen[0].sha1
    else missing.push(chosen.length === 0 ? 'A Developer ID Application certificate in the keychain: macOS opens a download only with one.' : 'USUALBOT_DESKTOP_SIGN: there’s more than one Developer ID certificate, so say which.')
    if (!env.USUALBOT_DESKTOP_NOTARY) missing.push('USUALBOT_DESKTOP_NOTARY: the name `xcrun notarytool store-credentials` saved Apple’s sign-in under.')
    else if (ask('xcrun', ['notarytool', 'history', '--keychain-profile', env.USUALBOT_DESKTOP_NOTARY]).status !== 0) missing.push(`Apple’s sign-in “${env.USUALBOT_DESKTOP_NOTARY}” for notarytool: it isn’t in the keychain, or Apple refuses it.`)
    if (!env.CLOUDFLARE_ACCOUNT_ID) missing.push('CLOUDFLARE_ACCOUNT_ID: the account with the update service.')
    else if (ask('npx', ['--yes', 'wrangler@4', 'd1', 'info', 'usual-bot-updates'], { cwd: join(root, 'Services', 'updates') }).status !== 0) missing.push('Cloudflare: Wrangler can’t reach the update service’s database. Sign in with `npx wrangler@4 login`, or set CLOUDFLARE_API_TOKEN.')
    return missing
  }
}

const make = {
  iphone({ step }) {
    step('scripts/testflight.sh', [])
  },
  mac({ words, headlines, folder, work, step, answer }) {
    const out = join(folder, 'mac')
    const app = join(out, 'Usual Bot-darwin-arm64', 'Usual Bot.app')
    const notes = join(folder, 'notes.md')
    writeFileSync(notes, newSince(work, answer) || headlines)
    for (const part of ['Web', 'Desktop']) step('pnpm', ['install', '--frozen-lockfile'], { cwd: join(work, part) })
    step(process.execPath, ['Desktop/scripts/package.mjs', `--out=${out}`])
    step(process.execPath, ['Desktop/scripts/disk-image.mjs', app, out])
    step(process.execPath, ['Desktop/scripts/publish-update.mjs', app, `--words=${words}`, `--notes=${notes}`, `--image=${join(out, 'Usual-Bot.dmg')}`])
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const saved = join(homedir(), '.config', 'usual-bot', 'release.env')
    process.exitCode = main(asked(process.argv.slice(2)), settingsIn(existsSync(saved) ? readFileSync(saved, 'utf8') : '', process.env))
  } catch (error) {
    if (!(error instanceof Problem)) throw error
    console.error(error.message)
    process.exitCode = 1
  }
}
