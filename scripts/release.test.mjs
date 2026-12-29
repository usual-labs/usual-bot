/** `release.mjs`, in throwaway repositories with every program that reaches Apple, GitHub or Cloudflare faked. */
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { appendFileSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, test } from 'node:test'
import { asked, cardWords, developerIDs, settingsIn } from './release.mjs'

const made = []
after(() => made.forEach((path) => rmSync(path, { recursive: true, force: true })))
const folder = (name) => {
  const path = mkdtempSync(join(tmpdir(), `usual-bot-${name}-`))
  made.push(path)
  return path
}

const sha1 = 'A'.repeat(40)
const certificate = `  1) ${'B'.repeat(40)} "Apple Development: Someone (AAAAAAAAAA)"\n  2) ${sha1} "Developer ID Application: Example (ABCDE12345)"\n     2 valid identities found\n`
const settings = { DEVELOPMENT_TEAM: 'ABCDE12345', USUALBOT_DESKTOP_NOTARY: 'usual-bot', CLOUDFLARE_ACCOUNT_ID: '0123' }

/** Somewhere to release from. `log` is what the faked programs were asked, `done` what GitHub keeps as statuses. */
function place() {
  const [root, origin, programs, home] = ['release', 'origin', 'programs', 'home'].map(folder)
  const [log, done] = [join(home, 'log'), join(home, 'done')]
  writeFileSync(log, '')
  writeFileSync(done, '')
  const write = (path, text, mode = 0o755) => {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text, { mode })
  }
  const fake = (name, body) => writeFileSync(join(programs, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 })
  const gitEnv = { GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com' }
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', env: { ...process.env, ...gitEnv }, stdio: ['ignore', 'pipe', 'pipe'] }).trim()

  fake('gh', `echo "gh $*" >> '${log}'
case "$*" in
  *"/status --jq"*) cat '${done}' ;;
  "workflow run"*) [ -z "$REVIEW_SAYS_NO" ] || exit 1 ;;
  *"/statuses/"*) for arg; do case "$arg" in context=*) echo "\${arg#context=}" >> '${done}' ;; esac; done ;;
esac`)
  fake('security', `cat <<'LIST'\n${certificate}LIST`)
  fake('xcrun', `echo "xcrun $*" >> '${log}'`)
  fake('npx', `echo "npx $*" >> '${log}'`)
  fake('pnpm', ':')
  const said = (name) => `import { appendFileSync } from 'node:fs'\nimport { releaseNumbers } from '../../scripts/release-numbers.mjs'\nappendFileSync('${log}', ['${name}', releaseNumbers().version, process.env.USUALBOT_DESKTOP_SIGN, ...process.argv.slice(2)].join(' ') + '\\n')\n`
  for (const name of ['package', 'disk-image', 'publish-update']) write(`Desktop/scripts/${name}.mjs`, said(name))
  write('Web/package.json', '{}')
  write('Services/updates/wrangler.toml', '')
  write('scripts/testflight.sh', `#!/bin/sh\necho "testflight $(git tag --points-at HEAD | tr '\\n' ' ')" >> '${log}'\n[ -z "$APPLE_SAYS_NO" ]\n`)
  write('scripts/changelog.sh', '#!/bin/sh\necho "New in this build:"; echo "• Faster chat list."; echo "• Calls end when you hang up."\n')
  write('scripts/version.sh', '#!/bin/sh\necho 0.24.0\n')
  for (const name of ['release.mjs', 'release-numbers.mjs', 'turn.sh']) copyFileSync(new URL(name, import.meta.url), join(root, 'scripts', name))
  write('Integrations/usual-bot/plugin.yaml', 'version: "0.23.0"\n')
  write('Integrations/usual-bot/__init__.py', 'VERSION = "0.23.0"\n')
  write('Integrations/usual-bot/dashboard/manifest.json', '{\n  "version": "0.23.0"\n}\n')
  execFileSync('git', ['init', '-q', '--bare', origin])
  git('init', '-q', '-b', 'main')
  git('remote', 'add', 'origin', origin)
  git('add', '-A')
  git('commit', '-qm', 'Start')
  git('tag', '-a', 'v0.15.9', '-m', 'Usual Bot 0.15.9 (202612280000)')
  write('app.txt', 'one\n')
  git('add', '-A')
  git('commit', '-qm', 'More')
  git('push', '-q', 'origin', 'main', 'v0.15.9')
  const run = (args = [], env = settings) => {
    const { status, stdout, stderr } = spawnSync(process.execPath, ['scripts/release.mjs', ...args], { cwd: root, encoding: 'utf8', env: { PATH: `${programs}:${process.env.PATH}`, HOME: home, CI: '1', ...gitEnv, ...env } })
    return { status, said: stdout + stderr }
  }
  const asks = () => readFileSync(log, 'utf8').split('\n').filter(Boolean)
  return { root, home, origin, git, write, fake, run, asks }
}

const programsRun = (asks) => asks.flatMap((line) => /^(testflight|package|disk-image|publish-update) /.exec(line)?.[1] ?? [])

test('a release is one number for both apps, from main and not from what’s in the checkout', () => {
  const { root, git, write, run, asks } = place()
  write('app.txt', 'unfinished\n')
  const { status, said } = run()
  assert.equal(status, 0, said)
  assert.deepEqual(programsRun(asks()), ['testflight', 'package', 'disk-image', 'publish-update'])
  assert.match(said, /iPhone: Usual Bot 0\.24\.0 \(\d{12}\) is out\.\nMac: Usual Bot 0\.24\.0 \(\d{12}\) is out\./)
  const find = (start) => asks().find((line) => line.startsWith(start))
  assert.match(find('testflight'), /v0\.24\.0/)
  // The only Developer ID there is, without being told.
  assert.match(find('package'), new RegExp(`package 0\\.24\\.0 ${sha1} --out=`))
  assert.match(find('publish-update'), /--words=Faster chat list\. Calls end when you hang up\. --notes=\S+ --image=\S+Usual-Bot\.dmg$/)
  assert.match(asks().join('\n'), /beta-review\.yml .*build=\d{12} .*platforms=iphone .*submit=true/)
  assert.equal(git('ls-remote', '--tags', 'origin', 'v0.24.0', 'plugin-v0.24.0').split('\n').length, 2)
  assert.equal(readFileSync(join(root, 'app.txt'), 'utf8'), 'unfinished\n')
  assert.equal(git('worktree', 'list').split('\n').length, 1)

  // Nothing merged since.
  const again = run()
  assert.equal(again.status, 0)
  assert.match(again.said, /iPhone: \w{8} is out already\.\nMac: \w{8} is out already\./)
  assert.equal(programsRun(asks()).length, 4)
})

test('a release that stopped halfway is finished with the same number, also once main has moved on', () => {
  const { git, write, run, asks } = place()
  const first = run([], { ...settings, APPLE_SAYS_NO: '1' })
  assert.equal(first.status, 1)
  assert.match(first.said, /iPhone: not released\. Finish it.*release\.mjs 0\.24\.0 iphone\nMac: Usual Bot 0\.24\.0 \(\d{12}\) is out\./)
  assert.doesNotMatch(asks().join('\n'), /beta-review/)
  git('checkout', '-q', '--', '.')
  write('app.txt', 'two\n')
  git('commit', '-qam', 'Later')
  git('push', '-q', 'origin', 'main')
  const { status, said } = run(['0.24.0'])
  assert.equal(status, 0, said)
  assert.deepEqual(programsRun(asks()), ['testflight', 'package', 'disk-image', 'publish-update', 'testflight'])
  const numbers = [...(first.said + said).matchAll(/0\.24\.0 \((\d{12})\) is out/g)].map(([, build]) => build)
  assert.equal(numbers.length, 2)
  assert.equal(numbers[0], numbers[1])
})

test('an upload whose review didn’t start is done all the same: only the review is left', () => {
  const { run, asks } = place()
  const { status, said } = run(['iphone'], { ...settings, REVIEW_SAYS_NO: '1' })
  assert.equal(status, 1)
  assert.match(said, /run the Beta Review workflow on GitHub for build \d{12}/)
  assert.match(said, /iPhone: Usual Bot 0\.24\.0 \(\d{12}\) is out/)
  assert.match(run(['iphone']).said, /is out already/)
  assert.deepEqual(programsRun(asks()), ['testflight'])
})

test('what’s missing here is said before a number is taken, and the other app can still go', () => {
  const { git, fake, run, asks } = place()
  fake('security', 'echo "     0 valid identities found"')
  const { status, said } = run([], { DEVELOPMENT_TEAM: 'ABCDE12345' })
  assert.equal(status, 1)
  assert.match(said, /- A Developer ID Application certificate[\s\S]*- USUALBOT_DESKTOP_NOTARY[\s\S]*- CLOUDFLARE_ACCOUNT_ID[\s\S]*Nothing was released/)
  assert.equal(git('ls-remote', '--tags', 'origin', 'v0.24.0'), '')
  assert.deepEqual(programsRun(asks()), [])
  assert.equal(run(['iphone'], { DEVELOPMENT_TEAM: 'ABCDE12345' }).status, 0)
  assert.deepEqual(programsRun(asks()), ['testflight'])
})

test('--check makes nothing', () => {
  const { git, run, asks } = place()
  const { status, said } = run(['--check'])
  assert.equal(status, 0, said)
  assert.match(said, /Usual Bot 0\.24\.0\n[\s\S]*Faster chat list[\s\S]*Would release for iPhone and Mac/)
  assert.deepEqual(programsRun(asks()), [])
  assert.equal(git('ls-remote', '--tags', 'origin', 'v0.24.0'), '')
  assert.equal(git('tag', '--list'), 'v0.15.9')
})

test('a laptop keeps what it needs in a file, and the environment wins', () => {
  const { home, run } = place()
  mkdirSync(join(home, '.config', 'usual-bot'), { recursive: true })
  const file = join(home, '.config', 'usual-bot', 'release.env')
  assert.equal(existsSync(file), false)
  for (const [name, value] of Object.entries(settings)) appendFileSync(file, `${name}="${value}"\n`)
  assert.equal(run(['--check'], {}).status, 0)
  assert.deepEqual(settingsIn('# a note\nA=1\nB="two words"\nnot a line\n', { A: '2' }), { A: '2', B: 'two words' })
})

test('the command line', () => {
  assert.deepEqual(asked(['0.24.0', 'mac', '--words=Faster']), { version: '0.24.0', only: 'mac', isCheck: false, words: 'Faster' })
  for (const args of [['windows'], ['iphone', 'mac'], ['--word=x'], ['v0.24.0']]) assert.throws(() => asked(args), /Usage/)
  assert.equal(cardWords('Bug fixes and improvements'), 'Bug fixes and improvements')
  assert.deepEqual(developerIDs(certificate), [{ sha1, name: 'Developer ID Application: Example (ABCDE12345)' }])
})
