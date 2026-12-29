/**
 * The numbers every part of a release carries: one version for the Mac app, the iPhone app and the
 * plugin, and the exact commit of the plugin that goes with them. Nobody types any of them
 * (docs/agents/decisions.md › One number for every app). `scripts/release.mjs` runs this first.
 *
 *   node scripts/release-numbers.mjs              settles them for HEAD, before the builds
 *   node scripts/release-numbers.mjs --dry-run    says what they'd be; makes and pushes nothing
 *   node scripts/release-numbers.mjs --plugin-for 1.2.3
 *                                                 the plugin that goes with a release already out
 *
 * The version is `scripts/version.sh`'s, or the next minor above the plugin's when that's higher: the
 * plugin was at 0.23.0 while the apps were at 0.15, so they first meet at 0.24.0. The plugin takes it
 * only when the plugin changed since the release before: updating it restarts Hermes. Then this makes a
 * commit with the number written into the plugin's files, on no branch, held by the tag
 * `plugin-v<version>`: it's what the apps have Hermes install. `main` never changes.
 *
 * The release's own tag, `v<version>`, holds the build number in its message. Both tags are pushed
 * before anything is built, so a release settled on GitHub has the same numbers on a laptop, and one
 * that stopped halfway can be finished on the other. The builds read them from the tag
 * (`releaseNumbers`): a build of a commit without one says 0.0.0 and names no plugin commit.
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = join(dirname(fileURLToPath(import.meta.url)), '..')
const folder = 'Integrations/usual-bot'
const tagPrefix = 'plugin-v'
const versionShape = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/

/** Where the plugin says its version, and how each file writes it. Every other file is as on `main`. */
const stamps = [
  { path: `${folder}/plugin.yaml`, line: /^(version:\s*")[\d.]+(")/m },
  { path: `${folder}/__init__.py`, line: /^(VERSION = ")[\d.]+(")/m },
  { path: `${folder}/dashboard/manifest.json`, line: /^(\s*"version": ")[\d.]+(")/m }
]
/** What doesn't run on a gateway: a change there alone isn't a new plugin. */
const isForPeople = (path) => path.endsWith('.md') || path.startsWith(`${folder}/tests/`)

/** Below zero when `a` is the older version. */
export function compareVersions(a, b) {
  const [left, right] = [a, b].map((version) => version.split('.').map(Number))
  return left[0] - right[0] || left[1] - right[1] || left[2] - right[2]
}

function git(root, args, options = {}) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 1e8, ...options })
}

const pluginYaml = (root) => /^version:\s*"?([\d.]+)"?/m.exec(readFileSync(join(root, folder, 'plugin.yaml'), 'utf8'))?.[1]

/**
 * What a build made now carries. `USUALBOT_VERSION`, `USUALBOT_PLUGIN_VERSION` and `USUALBOT_PLUGIN_REF`
 * win, for the web image, whose build has no git. `ref` is `null` in a build that isn't a release: it
 * installs the newest plugin on GitHub, as before, and never updates it by itself.
 */
export function releaseNumbers(root = here, env = process.env, commit = 'HEAD') {
  const said = (name) => env[name]?.trim() || null
  const made = madeFor(root, commit)
  return {
    version: said('USUALBOT_VERSION') ?? made?.version ?? '0.0.0',
    build: made?.build ?? null,
    plugin: {
      version: said('USUALBOT_PLUGIN_VERSION') ?? made?.plugin.version ?? pluginYaml(root) ?? '0.0.0',
      ref: said('USUALBOT_PLUGIN_REF') ?? made?.plugin.ref ?? null
    }
  }
}

/**
 * What screens sent to iPhones between releases carry (`Mobile/scripts/pages.mjs --publishing`): the
 * release they go on top of, with its plugin. Nobody made a release of their own commit, and as 0.0.0 the app
 * would neither say its version nor keep the plugin up to date.
 */
export function numbersToPublish(root = here, env = process.env) {
  const tag = spawnSync('git', ['describe', '--tags', '--abbrev=0', '--match', 'v[0-9]*'], { cwd: root, encoding: 'utf8' }).stdout.trim()
  return releaseNumbers(root, env, tag ? `${tag}^{commit}` : 'HEAD')
}

/** What a commit was released as, from its `v<version>` tag: "Usual Bot 0.24.0 (202701021130)". */
function madeFor(root, commit = 'HEAD') {
  const [made] = git(root, ['for-each-ref', '--points-at', commit, 'refs/tags/v*', '--format=%(refname:strip=2) %(contents:subject)'])
    .split('\n')
    .flatMap((line) => {
      const [, version, build] = /^v(\S+) .*\((\d{12})\)$/.exec(line) ?? []
      return version && versionShape.test(version) ? [{ version, build }] : []
    })
    .sort((a, b) => compareVersions(b.version, a.version))
  const plugin = made && newestPlugin(tagsHere(root), made.version)
  // Without one, it's a release from before the plugin and the apps shared a number.
  return plugin ? { ...made, plugin } : null
}

/** The newest plugin among `tags` (`{ name, commit }`), up to `limit` when there is one. */
function newestPlugin(tags, limit = null) {
  return tags
    .flatMap(({ name, commit }) => (name.startsWith(tagPrefix) && versionShape.test(name.slice(tagPrefix.length)) ? [{ version: name.slice(tagPrefix.length), ref: commit }] : []))
    .filter(({ version }) => limit === null || compareVersions(version, limit) <= 0)
    .sort((a, b) => compareVersions(b.version, a.version))[0] ?? null
}

const tagsHere = (root) =>
  git(root, ['for-each-ref', `refs/tags/${tagPrefix}*`, '--format=%(refname:strip=2) %(objectname)'])
    .split('\n')
    .filter(Boolean)
    .map((line) => ({ name: line.split(' ')[0], commit: line.split(' ')[1] }))

/** The plugin that went out with a release, asked of GitHub: what the web image's workflow builds in. `null` before the first. */
export function pluginFor(version, root = here) {
  const tags = git(root, ['ls-remote', '--tags', 'origin', `refs/tags/${tagPrefix}*`])
    .split('\n')
    .filter(Boolean)
    .map((line) => ({ name: line.split('\t')[1].replace('refs/tags/', ''), commit: line.split('\t')[0] }))
  return newestPlugin(tags, version)
}

/** The plugin's files at a commit that run on a gateway, with `version` written in: the same text means the same plugin. */
function pluginAt(root, commit, version) {
  const files = git(root, ['ls-tree', '-r', commit, '--', `${folder}/`]).split('\n').filter(Boolean)
  return files
    .map((line) => ({ line, path: line.split('\t')[1] }))
    .filter(({ path }) => !isForPeople(path))
    .map(({ line, path }) => (stamps.some((stamp) => stamp.path === path) ? stamped(root, commit, path, version) : line))
    .join('\n')
}

function stamped(root, commit, path, version) {
  const text = git(root, ['show', `${commit}:${path}`])
  const { line } = stamps.find((stamp) => stamp.path === path)
  if (!line.test(text)) throw new Error(`${path} has no version to write over any more. Change scripts/release-numbers.mjs with it.`)
  return text.replace(line, `$1${version}$2`)
}

/** The next minor version after `version`. */
function nextMinor(version) {
  const [major, minor] = version.split('.').map(Number)
  return `${major}.${minor + 1}.0`
}

/**
 * A release of HEAD, whose version would be `next` going by the apps alone. Its plugin is the last
 * release's when nothing in it changed (`isNew: false`), or a new commit with this release's number.
 */
export function releaseOf(root, next, { dryRun = false } = {}) {
  const last = newestPlugin(tagsHere(root))
  const isNew = !last || pluginAt(root, 'HEAD', '0.0.0') !== pluginAt(root, last.ref, '0.0.0')
  // Apps compare numbers: a new plugin that isn't above the last one's would never reach anyone. The
  // same plugin may have this very number, from a release that got no further.
  const newest = last?.version ?? pluginYaml(root)
  const above = compareVersions(next, newest)
  const version = above > 0 || (above === 0 && !isNew) ? next : nextMinor(newest)
  if (!isNew) return { version, plugin: last, isNew }
  if (dryRun) return { version, plugin: { version, ref: null }, isNew }
  const work = mkdtempSync(join(tmpdir(), 'usual-bot-plugin-'))
  try {
    // Its own index: neither the checkout nor what's staged in it is touched.
    const env = { ...process.env, GIT_INDEX_FILE: join(work, 'index') }
    git(root, ['read-tree', 'HEAD'], { env })
    for (const { path } of stamps) {
      const blob = git(root, ['hash-object', '-w', '--stdin'], { input: stamped(root, 'HEAD', path, version) }).trim()
      git(root, ['update-index', '--cacheinfo', `100644,${blob},${path}`], { env })
    }
    const tree = git(root, ['write-tree'], { env }).trim()
    const ref = git(root, ['commit-tree', tree, '-p', 'HEAD', '-m', `Usual Bot plugin ${version}`]).trim()
    git(root, ['tag', `${tagPrefix}${version}`, ref])
    return { version, plugin: { version, ref }, isNew }
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

function make(root, dryRun) {
  if (!dryRun && git(root, ['status', '--porcelain']).trim() !== '') throw new Error('There are changes here that aren’t committed. A release is built from a commit.')
  // Settled on another machine, maybe.
  git(root, ['fetch', '--quiet', 'origin', 'refs/tags/v*:refs/tags/v*', `refs/tags/${tagPrefix}*:refs/tags/${tagPrefix}*`])
  const before = madeFor(root)
  if (before) return { ...before, again: true }
  const next = execFileSync('sh', ['scripts/version.sh'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim()
  const { version, plugin, isNew } = releaseOf(root, next, { dryRun })
  if (version !== next) console.error(`${version} rather than ${next}: every part has the same number, and the plugin’s is higher already.`)
  if (dryRun) return { version, plugin, isNew }
  const build = new Date().toISOString().replace(/\D/g, '').slice(0, 12)
  const tags = [...(isNew ? [`${tagPrefix}${version}`] : []), `v${version}`]
  try {
    git(root, ['tag', '-a', `v${version}`, '-m', `Usual Bot ${version} (${build})`, 'HEAD'])
    // Both or neither, and before any app names the plugin: Hermes fetches it from there.
    git(root, ['push', '--quiet', '--atomic', 'origin', ...tags.map((tag) => `refs/tags/${tag}`)])
  } catch (error) {
    // Nobody has them, so the next try works them out again.
    for (const tag of tags) spawnSync('git', ['tag', '-d', tag], { cwd: root, stdio: 'ignore' })
    throw new Error(`Couldn’t settle ${version} on GitHub, so nothing was built.\n${error.stderr ?? error.message}`)
  }
  return { version, build, plugin, isNew }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [flag, value] = process.argv.slice(2)
  try {
    if (flag === '--plugin-for') {
      if (!versionShape.test(value ?? '')) throw new Error('Say which release: --plugin-for 1.2.3')
      const plugin = pluginFor(value)
      console.log(`version=${plugin?.version ?? ''}\nref=${plugin?.ref ?? ''}`)
    } else if (flag === undefined || flag === '--dry-run') {
      const { version, build, plugin, isNew, again } = make(here, flag === '--dry-run')
      console.log(`Usual Bot ${version}${build ? ` (${build})` : ''}${again ? ', settled before for this commit' : ''}`)
      console.log(isNew === false || again ? `Plugin ${plugin.version}, ${again ? plugin.ref.slice(0, 8) : 'the same as in the last release: nobody’s Hermes restarts'}` : `Plugin ${plugin.version}, changed since the last release`)
    } else throw new Error('Usage: node scripts/release-numbers.mjs [--dry-run | --plugin-for <version>]')
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
