/**
 * Releases Usual Bot: the newest commit on `main`, under one number, to the iPhone and the Mac (a download
 * on GitHub, which every Mac with the app then updates itself to). A developer runs it on their own Mac:
 * GitHub makes no releases. docs/guides/releasing.md has what a Mac needs once.
 *
 * The iPhone gets a quick update, within minutes, when nothing native changed since the TestFlight build
 * people have. Otherwise a new TestFlight build.
 *
 *   node scripts/release.mjs                    both apps
 *   node scripts/release.mjs beta               both, only for people who turned on "Get beta versions"
 *   node scripts/release.mjs 0.24.0 --promote   gives everyone that beta, as it is: nothing is built
 *   node scripts/release.mjs iphone | mac       only that one, also with the others
 *   node scripts/release.mjs 0.24.0             what's still missing of 0.24.0: it stopped halfway, or
 *                                               another Mac did the rest
 *   --testflight                                a TestFlight build for the iPhone, also when a quick update would do
 *   --check                                     says what it would do and what's missing here; makes nothing
 *   --words="Faster chat list"                  what's new, in place of the changelog's headlines
 *
 * It builds in a folder of its own, so nothing unfinished in your checkout goes out. What's done is kept
 * on GitHub, on the commit: its number as a tag (scripts/release-numbers.mjs) and each app as a status,
 * the iPhone's with the TestFlight build it runs in.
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
/** On the commit, once `app` is out: for everyone, or as a beta. */
const statusOf = (app, isBeta = false) => `${isBeta ? 'beta' : 'release'}/${app}`
/** A TestFlight build stops opening 90 days after its upload, whatever quick updates it got since. In days. */
const freshFor = 60

/** Something to say in plain words, without a stack trace. */
class Problem extends Error {}

/** What the command line asks for. */
export function asked(args) {
  const request = { version: null, only: null, isCheck: false, isTestFlight: false, isBeta: false, isPromotion: false, words: null }
  for (const arg of args) {
    if (arg === '--check') request.isCheck = true
    else if (arg === '--testflight') request.isTestFlight = true
    else if (arg === 'beta') request.isBeta = true
    else if (arg === '--promote') request.isPromotion = true
    else if (arg.startsWith('--words=') && arg.length > 8) request.words = arg.slice(8).trim()
    else if (arg in apps && !request.only) request.only = arg
    else if (/^\d+\.\d+\.\d+$/.test(arg) && !request.version) request.version = arg
    else throw new Problem(`${arg} isn’t something this knows. Usage: node scripts/release.mjs [beta] [version] [iphone | mac] [--promote] [--testflight] [--check] [--words="…"]`)
  }
  if (request.isPromotion && (!request.version || request.isBeta || request.isTestFlight)) throw new Problem('Say which beta everyone gets: node scripts/release.mjs 0.24.0 --promote')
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

/** What GitHub keeps about an iPhone release: which native parts the build people have was made with, and when that was. */
export const nativeNote = ({ native, since }) => `native ${native} from ${since}`
/** A beta that came as a quick update: promoting it is one too. */
const quickNote = ' as a quick update'
export function nativeIn(note) {
  const [, native, since] = /, native (\w+) from (\d{12})$/.exec(note ?? '') ?? []
  return native ? { native, since } : null
}

/** Why the iPhone needs a TestFlight build, or `null` when a quick update does. `last` is the build people have. */
export function whyTestFlight({ isAsked, last, native, now = Date.now() }) {
  if (isAsked) return 'as you asked'
  if (!last) return 'as GitHub doesn’t know which build people have'
  if (last.native !== native) return 'as something native changed since the last one'
  const [, ...day] = /^(\d{4})(\d\d)(\d\d)/.exec(last.since)
  if (now - Date.parse(day.join('-')) > freshFor * 86_400_000) return `as the last one is from ${day.join('-')}, and a build stops opening after 90 days`
  return null
}

/** The Developer ID certificates in a `security find-identity` list, by SHA-1. */
export const developerIDs = (list) => [...list.matchAll(/^\s*\d+\)\s+([0-9A-F]{40})\s+"(Developer ID Application: .+)"$/gm)].map(([, sha1, name]) => ({ sha1, name }))

// Builds share the Mac with the developer's gateway (scripts/low-priority.sh).
const isShared = process.platform === 'darwin' && !process.env.CI && !process.env.USUALBOT_FULL_SPEED

function main(request, settings) {
  const env = { ...settings, EXPO_NO_TELEMETRY: '1' }
  const ask = (command, args, options = {}) => spawnSync(command, args, { cwd: root, env, encoding: 'utf8', maxBuffer: 1e8, ...options })
  const answer = (command, args, options) => {
    const { status, stdout, stderr, error } = ask(command, args, options)
    if (status !== 0) throw new Problem(`${command} ${args.slice(0, 2).join(' ')} failed.\n${stderr || stdout || error?.message}`)
    return stdout.trim()
  }

  answer('git', ['fetch', '--quiet', 'origin', '+refs/heads/main:refs/remotes/origin/main', 'refs/tags/v*:refs/tags/v*'])
  const commit = answer('git', ['rev-parse', request.version ? `v${request.version}^{commit}` : 'origin/main'])
  /** What's out of a commit, by app, with the note kept about it. */
  const outOf = (one) =>
    new Map(
      answer('gh', ['api', `repos/${repository}/commits/${one}/status`, '--jq', '.statuses[] | select(.state == "success") | [.context, .description] | @tsv'])
        .split('\n')
        .filter(Boolean)
        .map((line) => line.split('\t'))
    )
  const finished = outOf(commit)
  const wanted = request.only ? [request.only] : Object.keys(apps)
  if (request.isPromotion) return promote({ request, env, ask, answer, commit, outOf, wanted })
  if (!request.isBeta && wanted.some((app) => finished.has(statusOf(app, true)) && !finished.has(statusOf(app)))) {
    const version = request.version ?? answer('git', ['describe', '--tags', '--exact-match', '--match', 'v[0-9]*', commit]).slice(1)
    throw new Problem(`${version} is a beta, so nothing was released. To give it to everyone: node scripts/release.mjs ${version} --promote${request.only ? ` ${request.only}` : ''}`)
  }
  // An older one that's finished late would put people back on it.
  const later = request.version ? releasesIn(answer, '--contains', commit).filter((one) => one !== commit).map(outOf) : []
  const isOut = (out, app) => out.has(statusOf(app)) || out.has(statusOf(app, true))
  const isPast = (app) => later.some((out) => isOut(out, app))
  const todo = wanted.filter((app) => !isOut(finished, app) && !isPast(app))
  for (const app of wanted) if (!todo.includes(app)) console.log(`${apps[app]}: ${isOut(finished, app) ? `${commit.slice(0, 8)} is out already` : 'a later version is out already'}.`)
  if (todo.length === 0) return 0

  const folder = mkdtempSync(join(tmpdir(), 'usual-bot-release-'))
  const work = join(folder, 'usual-bot')
  /** A step in the release's own folder, shown as it goes. */
  const step = (command, args, options = {}) => {
    const [first, ...rest] = isShared ? ['taskpolicy', '-c', 'utility', command, ...args] : [command, ...args]
    const { status } = spawnSync(first, rest, { cwd: work, env, stdio: 'inherit', ...options })
    if (status !== 0) throw new Problem(`${[command, ...args.slice(0, 2)].map((part) => (part === process.execPath ? 'node' : part)).join(' ')} failed.`)
  }
  try {
    answer('git', ['worktree', 'add', '--quiet', '--detach', work, commit])
    // Before anything is asked of this machine: a quick update needs other things than a TestFlight build.
    const last = todo.includes('iphone') && !request.isTestFlight ? lastBuild(commit, answer, outOf, request.isBeta) : null
    const why = todo.includes('iphone') ? whyTestFlight({ isAsked: request.isTestFlight, last, native: last && nativeOf(work, answer) }) : null
    const isQuick = todo.includes('iphone') && why === null
    if (todo.includes('iphone')) console.log(isQuick ? 'iPhone: a quick update, within minutes. Nothing native changed.' : `iPhone: a TestFlight build, ${why}.`)

    const missing = todo.flatMap((app) => needs[app](env, ask, isQuick))
    if (missing.length > 0) {
      console.error(`Missing on this machine:\n${missing.map((line) => `- ${line}`).join('\n')}`)
      if (!request.isCheck) throw new Problem(`Nothing was released.${request.only ? '' : ` One app can go first: node scripts/release.mjs${request.isBeta ? ' beta' : ''} iphone, or mac.`}`)
    }

    // A beta says what's new since the version before it, and a release since the last one everyone got.
    const since = request.isBeta ? null : lastForEveryone(commit, answer, outOf)
    // One that's finished has its number, and its own copy of this script may not know `--settle`.
    step(process.execPath, ['scripts/release-numbers.mjs', request.isCheck || request.version ? '--dry-run' : '--settle'])
    const headlines = request.words ?? newSince(work, answer, since, ['--what-to-test'])
    console.log(headlines)
    if (request.isCheck) {
      console.log(`Would release${request.isBeta ? ' a beta' : ''} for ${todo.map((app) => apps[app]).join(' and ')}, from ${commit.slice(0, 8)}. Nothing was made.`)
      return missing.length > 0 ? 1 : 0
    }

    const { version, build } = numbersIn(work, answer)
    if (!build) throw new Problem(`${commit.slice(0, 8)} has no number, so nothing was built.`)
    const failed = []
    for (const app of todo) {
      try {
        make[app]({ headlines, words: request.words ?? cardWords(headlines), folder, work, step, answer, isQuick, last, since, isBeta: request.isBeta })
        const note = app === 'mac' ? '' : `${request.isBeta && isQuick ? quickNote : ''}, ${nativeNote(isQuick ? last : { native: readFileSync(join(work, 'build/TestFlight/native'), 'utf8').trim(), since: build })}`
        const kept = ask('gh', ['api', `repos/${repository}/statuses/${commit}`, '-f', 'state=success', '-f', `context=${statusOf(app, request.isBeta)}`, '-f', `description=Usual Bot ${version} (${build})${note}`])
        if (kept.status !== 0) console.error(`GitHub didn’t note that the ${apps[app]} is done, so finishing ${version} later would do it again.\n${kept.stderr}`)
      } catch (error) {
        if (!(error instanceof Problem)) throw error
        failed.push(app)
        console.error(error.message)
      }
    }
    // The internal group has it from here. A beta is only for them. Apple looks at it before outside testers do.
    const isUploaded = todo.includes('iphone') && !isQuick && !failed.includes('iphone')
    const isWaiting = isUploaded && !request.isBeta && !startReview(ask, build, headlines)
    for (const app of todo) console.log(`${apps[app]}: ${failed.includes(app) ? `not released. Finish it, here or on another machine: node scripts/release.mjs ${request.isBeta ? 'beta ' : ''}${version} ${app}` : `Usual Bot ${version} (${build}) is out${request.isBeta ? ' as a beta' : ''}${app === 'iphone' && isQuick ? ', as a quick update' : ''}${app === 'iphone' && !isQuick && request.isBeta ? ', on TestFlight for the internal group' : ''}.`}`)
    return failed.length > 0 || isWaiting ? 1 : 0
  } finally {
    ask('git', ['worktree', 'remove', '--force', work])
    rmSync(folder, { recursive: true, force: true })
  }
}

/** Asks Apple to look at a TestFlight build, for the testers outside. */
function startReview(ask, build, headlines) {
  const { status, stderr } = ask('gh', ['workflow', 'run', 'beta-review.yml', '--repo', repository, '--ref', 'main', '-f', `build=${build}`, '-f', 'platforms=iphone', '-f', 'submit=true', '-f', `what_to_test=${headlines}`])
  if (status !== 0) console.error(`Outside testers don’t have it yet: run the Beta Review workflow on GitHub for build ${build}, with Submit on.\n${stderr}`)
  return status === 0
}

/**
 * Gives everyone a beta: the same iPhone screens, TestFlight build and Mac app. Only the newest one, as an app never
 * goes back to an older version by itself.
 */
function promote({ request, env, ask, answer, commit, outOf, wanted }) {
  const out = outOf(commit)
  const later = releasesIn(answer, '--contains', commit).filter((one) => one !== commit).map(outOf)
  const todo = wanted.filter((app) => {
    const why = out.has(statusOf(app)) ? 'everyone has it already' : !out.has(statusOf(app, true)) ? `${request.version} was no beta` : later.some((one) => one.has(statusOf(app)) || one.has(statusOf(app, true))) ? 'a later version is out already' : null
    if (why) console.log(`${apps[app]}: ${why}.`)
    return why === null
  })
  if (todo.length === 0) return 0
  const missing = cloudflare(env, ask)
  if (missing.length > 0) {
    console.error(`Missing on this machine:\n${missing.map((line) => `- ${line}`).join('\n')}`)
    if (!request.isCheck) throw new Problem('Nothing was released.')
  }

  const folder = mkdtempSync(join(tmpdir(), 'usual-bot-promote-'))
  const work = join(folder, 'usual-bot')
  const step = (args) => {
    if (spawnSync(process.execPath, args, { cwd: work, env, stdio: 'inherit' }).status !== 0) throw new Problem(`${args[0]} failed.`)
  }
  try {
    answer('git', ['worktree', 'add', '--quiet', '--detach', work, commit])
    const { version, build } = numbersIn(work, answer)
    const since = lastForEveryone(commit, answer, outOf)
    const headlines = request.words ?? newSince(work, answer, since, ['--what-to-test'])
    console.log(headlines)
    const words = request.words ?? cardWords(headlines)
    const note = out.get(statusOf('iphone', true))
    const runsIn = nativeIn(note)
    const theirs = lastBuild(commit, answer, outOf)
    const isReviewed = runsIn !== null && theirs !== null && nativeNote(theirs) === nativeNote(runsIn)
    if (request.isCheck) {
      console.log(`Would give everyone ${version} for ${todo.map((app) => apps[app]).join(' and ')}${todo.includes('iphone') && !isReviewed ? ', with TestFlight build ' + runsIn?.since : ''}. Nothing was changed.`)
      return missing.length > 0 ? 1 : 0
    }
    const promotions = {
      iphone() {
        if (!runsIn) throw new Problem('GitHub doesn’t know which TestFlight build it runs in.')
        // One that was a TestFlight build itself has nothing else to give.
        if (note.includes(quickNote)) step(['Mobile/scripts/publish.mjs', `--promote=${commit}`])
        return isReviewed || startReview(ask, runsIn.since, headlines)
      },
      mac() {
        const notes = join(folder, 'notes.md')
        writeFileSync(notes, newSince(work, answer, since) || headlines)
        step(['Desktop/scripts/promote.mjs', version, `--words=${words}`, `--notes=${notes}`])
        return true
      }
    }
    let isDone = true
    for (const app of todo) {
      try {
        const isStarted = promotions[app]()
        isDone &&= isStarted
        const kept = ask('gh', ['api', `repos/${repository}/statuses/${commit}`, '-f', 'state=success', '-f', `context=${statusOf(app)}`, '-f', `description=${out.get(statusOf(app, true))}`])
        if (kept.status !== 0) console.error(`GitHub didn’t note that everyone has the ${apps[app]} app. Run this again: it changes nothing else.\n${kept.stderr}`)
        isDone &&= kept.status === 0
        console.log(`${apps[app]}: Usual Bot ${version} (${build}) is out for everyone${app === 'iphone' && !isReviewed ? ', once Apple has looked at its TestFlight build' : ''}.`)
      } catch (error) {
        if (!(error instanceof Problem)) throw error
        isDone = false
        console.error(`${error.message}\n${apps[app]}: not promoted. Try again: node scripts/release.mjs ${version} --promote ${app}`)
      }
    }
    return isDone ? 0 : 1
  } finally {
    ask('git', ['worktree', 'remove', '--force', work])
    rmSync(folder, { recursive: true, force: true })
  }
}

/** The pull requests' changelog since `before`, or since the version before this one: this one has its tag already. */
function newSince(work, answer, before, args = []) {
  before ??= answer('git', ['describe', '--tags', '--abbrev=0', '--match', 'v[0-9]*', 'HEAD^'], { cwd: work })
  return answer('scripts/changelog.sh', ['--since', before, ...args], { cwd: work })
}

function numbersIn(work, answer) {
  const module = pathToFileURL(join(work, 'scripts', 'release-numbers.mjs')).href
  return JSON.parse(answer(process.execPath, ['--input-type=module', '-e', `import { releaseNumbers } from ${JSON.stringify(module)}; console.log(JSON.stringify(releaseNumbers()))`]))
}

/** The commits of the newest releases before `commit` (`--merged`) or after it (`--contains`), itself among them, newest first. */
const releasesIn = (answer, which, commit) => answer('git', ['for-each-ref', which, commit, '--sort=-version:refname', '--count=100', '--format=%(*objectname)', 'refs/tags/v*']).split('\n').filter(Boolean)

/** The last version before `commit` that isn't only a beta. `null` when GitHub doesn't know of one. */
const lastForEveryone = (commit, answer, outOf) => releasesIn(answer, '--merged', commit).find((one) => one !== commit && Object.keys(apps).some((app) => outOf(one).has(statusOf(app)))) ?? null

/**
 * The TestFlight build people have by the time of `commit`: every iPhone release's note says. `null` when the last one's
 * doesn't. With `isBeta`, the one people who get betas have.
 */
function lastBuild(commit, answer, outOf, isBeta = false) {
  for (const release of releasesIn(answer, '--merged', commit)) {
    const out = outOf(release)
    const note = (isBeta ? out.get(statusOf('iphone', true)) : undefined) ?? out.get(statusOf('iphone'))
    if (note !== undefined) return nativeIn(note)
  }
  return null
}

/** What's native in the iPhone app at `work`, as one fingerprint: the same one the app itself goes by. */
function nativeOf(work, answer) {
  for (const part of ['Web', 'Mobile']) answer('pnpm', ['install', '--frozen-lockfile'], { cwd: join(work, part) })
  return JSON.parse(answer('pnpm', ['exec', 'expo-updates', 'runtimeversion:resolve', '--platform', 'ios'], { cwd: join(work, 'Mobile') }).split('\n').at(-1)).runtimeVersion
}

const cloudflare = (env, ask) => {
  if (!env.CLOUDFLARE_ACCOUNT_ID) return ['CLOUDFLARE_ACCOUNT_ID: the account with the update service.']
  const isThere = ask('npx', ['--yes', 'wrangler@4', 'd1', 'info', 'usual-bot-updates'], { cwd: join(root, 'Services', 'updates') }).status === 0
  return isThere ? [] : ['Cloudflare: Wrangler can’t reach the update service’s database. Sign in with `npx wrangler@4 login`, or set CLOUDFLARE_API_TOKEN.']
}

/**
 * What each app needs from this machine and doesn't have. Asked before a number is taken. It names a setting and
 * never repeats what it holds: somebody may have put the key or the password itself there.
 */
const needs = {
  iphone(env, ask, isQuick) {
    if (!isQuick) return env.DEVELOPMENT_TEAM ? [] : ['DEVELOPMENT_TEAM: the Apple team’s ID.']
    const key = env.USUALBOT_UPDATES_KEY ?? join(homedir(), '.config', 'usual-bot', 'app-updates-key.pem')
    const place = env.USUALBOT_UPDATES_KEY !== undefined ? 'in the file USUALBOT_UPDATES_KEY names' : 'at ~/.config/usual-bot/app-updates-key.pem'
    return [...(existsSync(key) ? [] : [`The key that signs quick updates, ${place}. With --testflight it isn’t needed.`]), ...cloudflare(env, ask)]
  },
  mac(env, ask) {
    const missing = []
    const found = developerIDs(ask('security', ['find-identity', '-v', '-p', 'codesigning']).stdout ?? '')
    const chosen = env.USUALBOT_DESKTOP_SIGN ? found.filter(({ sha1, name }) => [sha1.toLowerCase(), name.toLowerCase()].some((known) => known.includes(env.USUALBOT_DESKTOP_SIGN.toLowerCase()))) : found
    if (chosen.length === 1) env.USUALBOT_DESKTOP_SIGN = chosen[0].sha1
    else missing.push(chosen.length === 0 ? 'A Developer ID Application certificate in the keychain: macOS opens a download only with one.' : 'USUALBOT_DESKTOP_SIGN: there’s more than one Developer ID certificate, so say which.')
    if (!env.USUALBOT_DESKTOP_NOTARY) missing.push('USUALBOT_DESKTOP_NOTARY: the name `xcrun notarytool store-credentials` saved Apple’s sign-in under.')
    else if (ask('xcrun', ['notarytool', 'history', '--keychain-profile', env.USUALBOT_DESKTOP_NOTARY]).status !== 0) missing.push('Apple’s sign-in for notarytool: the one USUALBOT_DESKTOP_NOTARY names isn’t in the keychain, or Apple refuses it.')
    return [...missing, ...cloudflare(env, ask)]
  }
}

const make = {
  iphone({ step, work, words, answer, isQuick, last, isBeta }) {
    if (!isQuick) return step('scripts/testflight.sh', [])
    // Not through pnpm, whose shell would run what's in backticks in the words.
    const mobile = { cwd: join(work, 'Mobile') }
    step(process.execPath, ['scripts/pages.mjs', '--publishing'], mobile)
    // What to go back to when it's the first one that build gets.
    const [installed] = answer('git', ['for-each-ref', '--format=%(*objectname) %(contents:subject)', 'refs/tags/v*']).split('\n').filter((line) => line.endsWith(`(${last.since})`))
    step(process.execPath, ['scripts/publish.mjs', `--words=${words}`, ...(isBeta ? ['--beta'] : []), ...(installed ? [`--installed=${installed.split(' ')[0]}`] : [])], mobile)
  },
  mac({ words, headlines, folder, work, step, answer, since, isBeta }) {
    const out = join(folder, 'mac')
    const app = join(out, 'Usual Bot-darwin-arm64', 'Usual Bot.app')
    const notes = join(folder, 'notes.md')
    writeFileSync(notes, newSince(work, answer, since) || headlines)
    for (const part of ['Web', 'Desktop']) step('pnpm', ['install', '--frozen-lockfile'], { cwd: join(work, part) })
    step('scripts/turn.sh', [process.execPath, 'Desktop/scripts/package.mjs', `--out=${out}`])
    step(process.execPath, ['Desktop/scripts/disk-image.mjs', app, out])
    step(process.execPath, ['Desktop/scripts/publish-update.mjs', app, `--words=${words}`, `--notes=${notes}`, `--image=${join(out, 'Usual-Bot.dmg')}`, ...(isBeta ? ['--beta'] : [])])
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
