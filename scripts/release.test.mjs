/** `release.mjs`, in throwaway repositories with every program that reaches Apple, GitHub or Cloudflare faked. */
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { appendFileSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, test } from 'node:test'
import { asked, cardWords, developerIDs, nativeIn, nativeNote, settingsIn, whyTestFlight } from './release.mjs'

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

/** Somewhere to release from. `log` is what the faked programs were asked, `done` what GitHub keeps as statuses: commit, app and note. */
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
  *"/status --jq"*) commit=\${2%/status}; grep "^\${commit##*/}	" '${done}' | cut -f2- || true ;;
  "workflow run"*) [ -z "$REVIEW_SAYS_NO" ] || exit 1 ;;
  *"/statuses/"*) for arg; do case "$arg" in context=*) app=\${arg#context=} ;; description=*) note=\${arg#description=} ;; esac; done; printf '%s\t%s\t%s\n' "\${2##*/}" "$app" "$note" >> '${done}' ;;
esac`)
  fake('security', `cat <<'LIST'\n${certificate}LIST`)
  fake('xcrun', `echo "xcrun $*" >> '${log}'`)
  fake('npx', `echo "npx $*" >> '${log}'`)
  // Expo's fingerprint: what's in the one file that stands for everything native.
  fake('pnpm', `case "$*" in *runtimeversion:resolve*) echo "{\\"runtimeVersion\\":\\"$(cat native.txt)\\"}" ;; esac`)
  const said = (name) => `import { appendFileSync } from 'node:fs'\nimport { releaseNumbers } from '../../scripts/release-numbers.mjs'\nappendFileSync('${log}', ['${name}', releaseNumbers().version, process.env.USUALBOT_DESKTOP_SIGN, ...process.argv.slice(2)].join(' ') + '\\n')\n`
  for (const name of ['package', 'disk-image', 'publish-update', 'promote']) write(`Desktop/scripts/${name}.mjs`, said(name))
  for (const name of ['pages', 'publish']) write(`Mobile/scripts/${name}.mjs`, said(name))
  write('Mobile/native.txt', 'aaaa1111')
  write('Web/package.json', '{}')
  write('Services/updates/wrangler.toml', '')
  write('scripts/testflight.sh', `#!/bin/sh\necho "testflight $(git tag --points-at HEAD | tr '\\n' ' ')" >> '${log}'\nmkdir -p build/TestFlight && cp Mobile/native.txt build/TestFlight/native\n[ -z "$APPLE_SAYS_NO" ]\n`)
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
  mkdirSync(join(home, '.config', 'usual-bot'), { recursive: true })
  writeFileSync(join(home, '.config', 'usual-bot', 'app-updates-key.pem'), '')
  /** Something merged, that the next release takes. */
  const merge = (path, text) => {
    write(path, text)
    git('add', '-A')
    git('commit', '-qm', `Change ${path}`)
    git('push', '-q', 'origin', 'main')
  }
  const run = (args = [], env = settings) => {
    const { status, stdout, stderr } = spawnSync(process.execPath, ['scripts/release.mjs', ...args], { cwd: root, encoding: 'utf8', env: { PATH: `${programs}:${process.env.PATH}`, HOME: home, CI: '1', ...gitEnv, ...env } })
    return { status, said: stdout + stderr }
  }
  const asks = () => readFileSync(log, 'utf8').split('\n').filter(Boolean)
  return { root, home, git, write, fake, merge, run, asks }
}

const programsRun = (asks) => asks.flatMap((line) => /^(testflight|publish|package|disk-image|publish-update|promote) /.exec(line)?.[1] ?? [])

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

test('the iPhone gets a quick update until something native changes', () => {
  const { git, merge, run, asks } = place()
  // Which one is next is version.sh's to say: here the newest tag's next patch.
  merge('scripts/version.sh', `#!/bin/sh\ngit describe --tags --abbrev=0 --match 'v0.24.*' 2> /dev/null | awk -F. '{ print "0.24." $3 + 1; f = 1 } END { if (!f) print "0.24.0" }'\n`)
  assert.match(run(['iphone']).said, /iPhone: a TestFlight build, as GitHub doesn’t know which build people have\./)

  merge('app.txt', 'a new screen\n')
  assert.match(run(['--check']).said, /iPhone: a quick update, within minutes\. Nothing native changed\./)
  const quick = run(['iphone'])
  assert.match(quick.said, /iPhone: Usual Bot 0\.24\.1 \(\d{12}\) is out, as a quick update\./)
  const built = git('rev-parse', 'v0.24.0^{commit}')
  assert.match(asks().find((line) => line.startsWith('publish ')), new RegExp(`^publish 0\\.24\\.1 .*--words=Faster chat list\\. Calls end when you hang up\\. --installed=${built}$`))

  merge('app.txt', 'another\n')
  assert.match(run(['iphone', '--testflight']).said, /iPhone: a TestFlight build, as you asked\.[\s\S]*0\.24\.2 \(\d{12}\) is out\./)
  merge('app.txt', 'and another\n')
  assert.equal(run(['iphone']).status, 0)
  merge('Mobile/native.txt', 'bbbb2222')
  assert.match(run(['iphone']).said, /iPhone: a TestFlight build, as something native changed since the last one\./)
  assert.deepEqual(programsRun(asks()), ['testflight', 'publish', 'testflight', 'publish', 'testflight'])
  // Only what Apple has to look at.
  assert.equal(asks().filter((line) => line.includes('beta-review.yml')).length, 3)

  // Whichever release you ask, GitHub says which build it runs in.
  const builds = [...asks().join('\n').matchAll(/description=Usual Bot (\S+) \((\d{12})\), native (\w+) from (\d{12})/g)]
  assert.deepEqual(builds.map(([, version, , native]) => [version, native]), [['0.24.0', 'aaaa1111'], ['0.24.1', 'aaaa1111'], ['0.24.2', 'aaaa1111'], ['0.24.3', 'aaaa1111'], ['0.24.4', 'bbbb2222']])
  assert.deepEqual([builds[1][4], builds[3][4]], [builds[0][2], builds[2][2]])
  assert.equal(git('worktree', 'list').split('\n').length, 1)
})

test('a beta reaches only those who ask, and everyone gets the same one once it’s promoted', () => {
  const { git, merge, run, asks } = place()
  merge('scripts/version.sh', `#!/bin/sh\ngit describe --tags --abbrev=0 --match 'v0.24.*' 2> /dev/null | awk -F. '{ print "0.24." $3 + 1; f = 1 } END { if (!f) print "0.24.0" }'\n`)
  merge('scripts/changelog.sh', `#!/bin/sh\necho "• Since $(git describe --tags "$2")."\n`)
  const since = (from = 0) => asks().slice(from)
  const reviews = (from) => since(from).filter((line) => line.includes('beta-review.yml'))
  assert.equal(run().status, 0)

  // Something native: TestFlight, for the internal group and without Apple's review.
  merge('Mobile/native.txt', 'bbbb2222')
  let from = asks().length
  const native = run(['beta'])
  assert.equal(native.status, 0, native.said)
  assert.match(native.said, /iPhone: Usual Bot 0\.24\.1 \(\d{12}\) is out as a beta, on TestFlight for the internal group\.\nMac: Usual Bot 0\.24\.1 \(\d{12}\) is out as a beta\./)
  assert.deepEqual(reviews(from), [])
  assert.match(since(from).find((line) => line.startsWith('publish-update ')), / --beta$/)
  assert.match(since(from).join('\n'), /context=beta\/iphone[\s\S]*context=beta\/mac/)
  assert.doesNotMatch(since(from).join('\n'), /context=release/)

  // The next one runs in that build.
  merge('app.txt', 'two\n')
  from = asks().length
  const quick = run(['beta'])
  assert.match(quick.said, /iPhone: Usual Bot 0\.24\.2 \(\d{12}\) is out as a beta, as a quick update\./)
  assert.match(since(from).find((line) => line.startsWith('publish ')), /--words=Since v0\.24\.1\. --beta --installed=\w{40}$/)
  assert.match(run(['beta']).said, /is out already/)

  // Nobody else gets one by accident, nor one that's no longer the newest.
  const accident = run()
  assert.equal(accident.status, 1)
  assert.match(accident.said, /0\.24\.2 is a beta, so nothing was released.*0\.24\.2 --promote/)
  assert.match(run(['0.24.1', '--promote']).said, /iPhone: a later version is out already\.\nMac: a later version is out already\./)
  assert.match(run(['0.24.0', '--promote']).said, /everyone has it already/)
  from = asks().length
  assert.match(run(['0.24.2', '--promote', '--check']).said, /Would give everyone 0\.24\.2 for iPhone and Mac, with TestFlight build \d{12}/)
  assert.deepEqual(programsRun(since(from)), [])

  // Apple gets the build it runs in, not one of its own number.
  const promoted = run(['0.24.2', '--promote'])
  assert.equal(promoted.status, 0, promoted.said)
  assert.deepEqual(programsRun(since(from)), ['publish', 'promote'])
  assert.match(since(from).join('\n'), new RegExp(`--promote=${git('rev-parse', 'v0.24.2^{commit}')}`))
  const [, build] = /native bbbb2222 from (\d{12})/.exec(since(from).join('\n'))
  assert.match(reviews(from)[0], new RegExp(`build=${build} .*what_to_test=• Since v0\\.24\\.0\\.`))
  assert.match(since(from).find((line) => line.startsWith('promote ')), /0\.24\.2 --words=Since v0\.24\.0\. --notes=/)
  assert.equal(git('worktree', 'list').split('\n').length, 1)
  assert.match(run().said, /is out already/)

  // From here a release for everyone starts from that build, and says what's new since then.
  merge('app.txt', 'three\n')
  from = asks().length
  assert.match(run(['iphone']).said, /quick update, within minutes[\s\S]*Since v0\.24\.2/)
  assert.deepEqual(reviews(from), [])
})

test('a beta that everyone’s iPhones can take is promoted without Apple', () => {
  const { merge, run, asks } = place()
  merge('scripts/version.sh', `#!/bin/sh\ngit describe --tags --abbrev=0 --match 'v0.24.*' > /dev/null 2>&1 && echo 0.24.1 || echo 0.24.0\n`)
  run(['iphone'])
  merge('app.txt', 'two\n')
  assert.equal(run(['beta', 'iphone']).status, 0)
  const from = asks().length
  const { status, said } = run(['0.24.1', '--promote'])
  assert.equal(status, 0, said)
  assert.match(said, /Mac: 0\.24\.1 was no beta\.[\s\S]*iPhone: Usual Bot 0\.24\.1 \(\d{12}\) is out for everyone\.\n/)
  assert.doesNotMatch(asks().slice(from).join('\n'), /beta-review/)
})

test('without the key that signs quick updates nothing is numbered, and TestFlight still works', () => {
  const { home, merge, git, run } = place()
  assert.equal(run(['iphone']).status, 0)
  merge('app.txt', 'two\n')
  rmSync(join(home, '.config', 'usual-bot', 'app-updates-key.pem'))
  const { status, said } = run(['iphone'], { DEVELOPMENT_TEAM: 'ABCDE12345' })
  assert.equal(status, 1)
  assert.match(said, /- The key that signs quick updates, at .*With --testflight it isn’t needed\.\n- CLOUDFLARE_ACCOUNT_ID[\s\S]*Nothing was released/)
  // Somebody put the key where its file's name goes: that isn't repeated on screen.
  const mistaken = run(['iphone'], { DEVELOPMENT_TEAM: 'ABCDE12345', USUALBOT_UPDATES_KEY: 'the key itself' })
  assert.match(mistaken.said, /- The key that signs quick updates, in the file USUALBOT_UPDATES_KEY names\./)
  assert.doesNotMatch(mistaken.said, /the key itself/)
  assert.equal(git('tag', '--list', 'v0.24.*'), 'v0.24.0')
})

test('an older release isn’t finished once a later one is out', () => {
  const { merge, run, asks } = place()
  merge('scripts/version.sh', `#!/bin/sh\ngit describe --tags --abbrev=0 --match 'v0.24.*' > /dev/null 2>&1 && echo 0.24.1 || echo 0.24.0\n`)
  assert.equal(run(['iphone'], { ...settings, APPLE_SAYS_NO: '1' }).status, 1)
  merge('app.txt', 'two\n')
  assert.match(run(['iphone']).said, /0\.24\.1 \(\d{12}\) is out\./)
  const { status, said } = run(['0.24.0', 'iphone'])
  assert.equal(status, 0)
  assert.match(said, /iPhone: a later version is out already\./)
  assert.equal(programsRun(asks()).length, 2)
})

test('a TestFlight build is replaced well before it stops opening', () => {
  const last = { native: 'aaaa1111', since: '202701021130' }
  const on = (day) => whyTestFlight({ last, native: 'aaaa1111', now: Date.parse(day) })
  assert.equal(on('2027-03-01'), null)
  assert.match(on('2027-03-05'), /from 2027-01-02, and a build stops opening after 90 days/)
  assert.deepEqual(nativeIn(`Usual Bot 0.24.0 (202701021130), ${nativeNote(last)}`), last)
  assert.equal(nativeIn('Usual Bot 0.24.0 (202701021130)'), null)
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
  // The password where its saved name goes: that isn't repeated on screen.
  fake('xcrun', 'exit 1')
  const mistaken = run(['mac'], { ...settings, USUALBOT_DESKTOP_NOTARY: 'the password itself' })
  assert.match(mistaken.said, /- Apple’s sign-in for notarytool: the one USUALBOT_DESKTOP_NOTARY names isn’t in the keychain/)
  assert.doesNotMatch(mistaken.said, /the password itself/)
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
  const file = join(home, '.config', 'usual-bot', 'release.env')
  assert.equal(existsSync(file), false)
  for (const [name, value] of Object.entries(settings)) appendFileSync(file, `${name}="${value}"\n`)
  assert.equal(run(['--check'], {}).status, 0)
  assert.deepEqual(settingsIn('# a note\nA=1\nB="two words"\nnot a line\n', { A: '2' }), { A: '2', B: 'two words' })
})

test('the command line', () => {
  assert.deepEqual(asked(['0.24.0', 'mac', '--words=Faster']), { version: '0.24.0', only: 'mac', isCheck: false, isTestFlight: false, isBeta: false, isPromotion: false, words: 'Faster' })
  assert.deepEqual([asked(['beta', 'iphone']).isBeta, asked(['0.24.0', '--promote']).isPromotion], [true, true])
  for (const args of [['--promote'], ['beta', '0.24.0', '--promote']]) assert.throws(() => asked(args), /Say which beta/)
  for (const args of [['windows'], ['iphone', 'mac'], ['--word=x'], ['v0.24.0']]) assert.throws(() => asked(args), /Usage/)
  assert.equal(cardWords('Bug fixes and improvements'), 'Bug fixes and improvements')
  assert.deepEqual(developerIDs(certificate), [{ sha1, name: 'Developer ID Application: Example (ABCDE12345)' }])
})
