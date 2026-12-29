/** `release-numbers.mjs`, in throwaway repositories: nothing here reaches GitHub. */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { numbersToPublish, pluginFor, releaseNumbers, releaseOf } from './release-numbers.mjs'

const made = []
after(() => made.forEach((path) => rmSync(path, { recursive: true, force: true })))

// The developer's own git settings, such as signed commits, stay out.
Object.assign(process.env, { GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com' })

const plugin = 'Integrations/usual-bot'

function repository() {
  const root = mkdtempSync(join(tmpdir(), 'usual-bot-numbers-'))
  made.push(root)
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  const write = (path, text) => {
    mkdirSync(join(root, path, '..'), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  const commit = (words) => {
    git('add', '-A')
    git('commit', '-q', '-m', words)
    return git('rev-parse', 'HEAD')
  }
  git('init', '-q', '-b', 'main')
  write(`${plugin}/plugin.yaml`, 'name: usual-bot\nversion: "0.23.0"\n')
  write(`${plugin}/__init__.py`, 'VERSION = "0.23.0"\n')
  write(`${plugin}/dashboard/manifest.json`, '{\n  "name": "usual-bot",\n  "version": "0.23.0"\n}\n')
  write(`${plugin}/push.py`, 'send = 1\n')
  write(`${plugin}/README.md`, 'About it.\n')
  write(`${plugin}/tests/test_push.py`, 'pass\n')
  write('app.txt', 'one\n')
  commit('Start')
  return { root, git, write, commit }
}

test('a release writes its number into the plugin on a commit of its own, and leaves the branch alone', () => {
  const { root, git } = repository()
  const head = git('rev-parse', 'HEAD')
  const { version, plugin: { version: number, ref }, isNew } = releaseOf(root, '1.0.0')
  assert.deepEqual([version, number, isNew], ['1.0.0', '1.0.0', true])
  assert.match(git('show', `${ref}:${plugin}/plugin.yaml`), /version: "1\.0\.0"/)
  assert.match(git('show', `${ref}:${plugin}/__init__.py`), /VERSION = "1\.0\.0"/)
  assert.equal(JSON.parse(git('show', `${ref}:${plugin}/dashboard/manifest.json`)).version, '1.0.0')
  assert.equal(git('show', `${ref}:${plugin}/push.py`), 'send = 1')
  assert.equal(git('rev-parse', 'plugin-v1.0.0'), ref)
  assert.equal(git('rev-parse', `${ref}^`), head)
  assert.equal(git('rev-parse', 'HEAD'), head)
  assert.equal(git('status', '--porcelain'), '')
})

test('a release that changes nothing in the plugin keeps the last one, so nobody’s Hermes restarts', () => {
  const { root, write, commit } = repository()
  const first = releaseOf(root, '1.0.0').plugin
  write('app.txt', 'two\n')
  commit('The app only')
  assert.deepEqual(releaseOf(root, '1.0.1'), { version: '1.0.1', plugin: first, isNew: false })
  write(`${plugin}/README.md`, 'More about it.\n')
  write(`${plugin}/tests/test_push.py`, 'assert True\n')
  commit('Its words and tests only')
  assert.equal(releaseOf(root, '1.0.2').plugin.ref, first.ref)
  // A number typed by hand changes nothing that runs.
  write(`${plugin}/__init__.py`, 'VERSION = "0.24.0"\n')
  commit('A typed number')
  assert.equal(releaseOf(root, '1.0.3').plugin.ref, first.ref)
})

test('a changed, new or deleted file is a new plugin with that release’s number', () => {
  const { root, git, write, commit } = repository()
  releaseOf(root, '1.0.0')
  write(`${plugin}/push.py`, 'send = 2\n')
  commit('Changed')
  const second = releaseOf(root, '1.1.0')
  assert.deepEqual([second.plugin.version, second.isNew], ['1.1.0', true])
  write(`${plugin}/rooms.py`, 'x = 1\n')
  commit('New')
  assert.equal(releaseOf(root, '1.2.0').plugin.version, '1.2.0')
  git('rm', '-q', `${plugin}/rooms.py`)
  commit('Deleted')
  assert.equal(releaseOf(root, '1.10.0').plugin.version, '1.10.0')
  write('app.txt', 'three\n')
  commit('The app only')
  assert.equal(releaseOf(root, '1.10.1').plugin.version, '1.10.0')
})

test('a release that isn’t above the plugin’s number takes the next minor above it', () => {
  const { root, write, commit } = repository()
  assert.equal(releaseOf(root, '0.23.0', { dryRun: true }).version, '0.24.0')
  // The first: the apps were at 0.15 and the plugin at 0.23. 1.0.0 only comes by hand.
  const first = releaseOf(root, '0.15.9')
  assert.deepEqual([first.version, first.plugin.version], ['0.24.0', '0.24.0'])
  // The same release again, after a build of it failed and something in the app was fixed.
  write('app.txt', 'two\n')
  commit('The app only')
  assert.deepEqual(releaseOf(root, '0.24.0'), { version: '0.24.0', plugin: first.plugin, isNew: false })
  // Or something in the plugin: the plugin with that number is out already.
  write(`${plugin}/push.py`, 'send = 2\n')
  commit('Changed')
  assert.equal(releaseOf(root, '0.24.0', { dryRun: true }).version, '0.25.0')
  assert.equal(releaseOf(root, '0.24.1', { dryRun: true }).version, '0.24.1')
})

test('a plugin file that stopped saying its version stops the release', () => {
  const { root, write, commit } = repository()
  write(`${plugin}/__init__.py`, 'version = "0.23.0"\n')
  commit('Renamed')
  assert.throws(() => releaseOf(root, '1.0.0'), /__init__\.py has no version/)
})

test('saying what it would be makes nothing', () => {
  const { root, git } = repository()
  assert.deepEqual(releaseOf(root, '1.0.0', { dryRun: true }), { version: '1.0.0', plugin: { version: '1.0.0', ref: null }, isNew: true })
  assert.equal(git('tag', '--list'), '')
})

test('a build takes the release’s numbers only at the commit they were made for', () => {
  const { root, git, write, commit } = repository()
  const local = { version: '0.0.0', build: null, plugin: { version: '0.23.0', ref: null } }
  assert.deepEqual(releaseNumbers(root, {}), local)
  // An app tagged before the plugin shared its number, and tags that are no version.
  git('tag', '-a', 'v0.15.9', '-m', 'Usual Bot 0.15.9 (202612280000)')
  assert.deepEqual(releaseNumbers(root, {}), local)
  assert.deepEqual(numbersToPublish(root, {}), local)
  const { plugin: theirs } = releaseOf(root, '1.0.0')
  git('tag', '-a', 'v1.0.0', '-m', 'Usual Bot 1.0.0 (202701010000)')
  git('tag', '-a', 'v2.0.0-beta', '-m', 'Usual Bot 2.0.0-beta (202701010000)')
  git('tag', 'v3.0.0')
  assert.deepEqual(releaseNumbers(root, {}), { version: '1.0.0', build: '202701010000', plugin: theirs })
  write('app.txt', 'two\n')
  commit('Later')
  assert.deepEqual(releaseNumbers(root, {}), local)
  // New screens for an iPhone go on top of the release before them.
  assert.deepEqual(numbersToPublish(root, {}), { version: '1.0.0', build: '202701010000', plugin: theirs })
  // The web image's build has no git and is told.
  assert.deepEqual(releaseNumbers(root, { USUALBOT_VERSION: '1.0.0', USUALBOT_PLUGIN_VERSION: '1.0.0', USUALBOT_PLUGIN_REF: 'b'.repeat(40) }).plugin, { version: '1.0.0', ref: 'b'.repeat(40) })
  assert.deepEqual(releaseNumbers(root, { USUALBOT_VERSION: '0.15.9', USUALBOT_PLUGIN_VERSION: '', USUALBOT_PLUGIN_REF: '' }), { ...local, version: '0.15.9' })
})

/** A repository with somewhere to push to, and `run` for the script itself in a checkout of it. */
function released() {
  const { root, git, write, commit } = repository()
  const origin = mkdtempSync(join(tmpdir(), 'usual-bot-origin-'))
  made.push(origin)
  execFileSync('git', ['init', '-q', '--bare', origin])
  git('remote', 'add', 'origin', origin)
  write('scripts/version.sh', 'echo "${NEXT:-1.0.0}"\n')
  write('scripts/release-numbers.mjs', readFileSync(new URL('./release-numbers.mjs', import.meta.url), 'utf8'))
  commit('The release scripts')
  git('push', '-q', 'origin', 'main')
  const runIn = (folder) => (env = {}, ...args) => execFileSync(process.execPath, ['scripts/release-numbers.mjs', ...args], { cwd: folder, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ...env } })
  return { root, origin, git, write, commit, run: runIn(root), runIn }
}

test('the numbers are settled once for a commit, and another machine finds the same ones', () => {
  const { root, origin, write, commit, git, run, runIn } = released()
  assert.match(run({}, '--dry-run'), /Usual Bot 1\.0\.0\nPlugin 1\.0\.0, changed/)
  assert.equal(pluginFor('1.0.0', root), null)

  assert.match(run(), /Usual Bot 1\.0\.0 \(\d{12}\)/)
  const first = releaseNumbers(root, {})
  assert.equal(first.version, '1.0.0')
  assert.deepEqual(pluginFor('1.0.0', root), first.plugin)
  // Again for the same commit: a build that failed is made again with the same numbers.
  assert.match(run({ NEXT: '9.9.9' }), /1\.0\.0.*settled before/)

  const laptop = mkdtempSync(join(tmpdir(), 'usual-bot-laptop-'))
  made.push(laptop)
  const onLaptop = (...args) => execFileSync('git', args, { cwd: laptop, stdio: 'ignore' })
  onLaptop('init', '-q', '-b', 'main')
  onLaptop('remote', 'add', 'origin', origin)
  onLaptop('fetch', '-q', '--no-tags', 'origin', 'main')
  onLaptop('reset', '-q', '--hard', 'FETCH_HEAD')
  assert.equal(releaseNumbers(laptop, {}).version, '0.0.0')
  assert.match(runIn(laptop)({ NEXT: '9.9.9' }), /1\.0\.0.*settled before/)
  assert.deepEqual(releaseNumbers(laptop, {}), first)

  write(`${plugin}/push.py`, 'send = 2\n')
  commit('Changed')
  run({ NEXT: '1.1.0' })
  // An older release, built again, keeps its own plugin.
  assert.deepEqual(pluginFor('1.0.5', root), first.plugin)
  assert.equal(pluginFor('1.1.0', root).version, '1.1.0')
  git('checkout', '-q', 'v1.0.0')
  assert.deepEqual(releaseNumbers(root, {}), first)

  write('app.txt', 'unfinished\n')
  assert.throws(() => run({ NEXT: '1.2.0' }), /committed/)
})

test('numbers GitHub didn’t take are nobody’s: nothing is left behind, and the next try starts over', () => {
  const { origin, git, run } = released()
  const refuse = join(origin, 'hooks', 'pre-receive')
  mkdirSync(join(origin, 'hooks'), { recursive: true })
  writeFileSync(refuse, '#!/bin/sh\necho "Not allowed" >&2\nexit 1\n', { mode: 0o755 })
  assert.throws(() => run(), /Couldn’t settle 1\.0\.0[\s\S]*Not allowed/)
  assert.equal(git('tag', '--list'), '')
  rmSync(refuse)
  assert.match(run({ NEXT: '1.0.1' }), /Usual Bot 1\.0\.1 /)
})
