// `pnpm disk-image [app] [folder]`: the packaged app as a download for other Macs: Apple checks it
// (notarizing), then it goes in a disk image, which Apple checks too. Sends both to Apple.
// Needs an app packaged with a Developer ID in `USUALBOT_DESKTOP_SIGN`, and in `USUALBOT_DESKTOP_NOTARY`
// the name `xcrun notarytool store-credentials <name>` saved Apple's sign-in under.
// `--local` leaves Apple out, to look at the disk image: any signature will do.
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { desktopDir } from './build.mjs'
import { isDeveloperId } from './sign.mjs'

const stop = (why) => {
  console.error(why)
  process.exit(1)
}
function run(command, args) {
  const result = spawnSync(command, args, { encoding: 'utf8' })
  if (result.status !== 0) stop(`${command} ${args[0]} failed.\n${result.stdout}${result.stderr}`)
  return result.stdout
}

const isLocal = process.argv.includes('--local')
const [given, folder = join(desktopDir, 'release')] = process.argv.slice(2).filter((argument) => !argument.startsWith('--'))
const app = resolve(given ?? join(desktopDir, 'release', 'Usual Bot Desktop-darwin-arm64', 'Usual Bot Desktop.app'))
const identity = process.env.USUALBOT_DESKTOP_SIGN?.trim()
const profile = process.env.USUALBOT_DESKTOP_NOTARY?.trim()
if (!isLocal) {
  if (!identity || !isDeveloperId(identity)) stop('Set USUALBOT_DESKTOP_SIGN to a Developer ID Application certificate, and package the app with it first.')
  if (!profile) stop('Set USUALBOT_DESKTOP_NOTARY to the name notarytool saved Apple’s sign-in under.')
  if (!/Authority=Developer ID Application/.test(spawnSync('codesign', ['--display', '--verbose=2', app], { encoding: 'utf8' }).stderr)) stop('This app isn’t signed with a Developer ID. Package it again.')
}

/** Asks Apple, and waits. What Apple didn't like is in its log. */
function notarize(file) {
  const answer = JSON.parse(run('xcrun', ['notarytool', 'submit', file, '--keychain-profile', profile, '--wait', '--output-format', 'json']))
  if (answer.status !== 'Accepted') stop(`Apple said ${answer.status}.\n${run('xcrun', ['notarytool', 'log', answer.id, '--keychain-profile', profile])}`)
}

const work = mkdtempSync(join(tmpdir(), 'usual-bot-image-'))
try {
  if (!isLocal) {
    const zip = join(work, 'app.zip')
    run('ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', app, zip])
    notarize(zip)
    // Apple's answer inside the app: it opens on a Mac that's offline too.
    run('xcrun', ['stapler', 'staple', app])
  }
  const version = run('plutil', ['-extract', 'CFBundleShortVersionString', 'raw', join(app, 'Contents', 'Info.plist')]).trim()
  const contents = join(work, 'contents')
  mkdirSync(contents)
  run('ditto', [app, join(contents, basename(app))])
  symlinkSync('/Applications', join(contents, 'Applications'))
  mkdirSync(folder, { recursive: true })
  const image = join(resolve(folder), `Usual-Bot-Desktop-${version}.dmg`)
  run('hdiutil', ['create', '-volname', 'Usual Bot Desktop', '-srcfolder', contents, '-format', 'ULFO', '-fs', 'APFS', '-ov', image])
  if (!isLocal) {
    run('codesign', ['--sign', identity, '--timestamp', image])
    notarize(image)
    run('xcrun', ['stapler', 'staple', image])
    // What another Mac asks before it opens each.
    run('spctl', ['--assess', '--type', 'execute', app])
    run('spctl', ['--assess', '--type', 'open', '--context', 'context:primary-signature', image])
  }
  console.log(`${image}${isLocal ? ' (not checked by Apple: for this Mac only)' : ''}`)
} finally {
  rmSync(work, { recursive: true, force: true })
}
