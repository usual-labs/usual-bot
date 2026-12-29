// Puts a Usual Bot.app together: the web client's built files, the app, its Swift helper and
// Apple's extensions. scripts/package.mjs uses it.
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { packager } from '@electron/packager'
import { partsAt, withParts } from '../../scripts/licences.mjs'
import { releaseNumbers } from '../../scripts/release-numbers.mjs'
import { desktopDir, webDir } from './build.mjs'
import { closeFuses } from './fuses.mjs'
import { signApp } from './sign.mjs'

const repository = join(desktopDir, '..')
export const release = join(desktopDir, 'release')
/** As the web client's build takes them: updates tell versions apart by the first. */
export const { version: appVersion, build: appBuild } = releaseNumbers()

function must(command, args) {
  if (spawnSync(command, args, { stdio: 'inherit' }).status !== 0) process.exit(1)
}

/** The app's icon. */
function makeIcon() {
  const iconset = join(desktopDir, 'out', 'icon.iconset')
  rmSync(iconset, { recursive: true, force: true })
  mkdirSync(iconset, { recursive: true })
  const artwork = join(webDir, 'artwork', 'app-icon')
  for (const size of [16, 32, 128, 256, 512]) {
    cpSync(join(artwork, `icon-${size}.png`), join(iconset, `icon_${size}x${size}.png`))
    cpSync(join(artwork, `icon-${size * 2}.png`), join(iconset, `icon_${size}x${size}@2x.png`))
  }
  const icon = join(desktopDir, 'out', 'icon.icns')
  must('iconutil', ['-c', 'icns', iconset, '-o', icon])
  return icon
}

/** Everything but the signature, in `out`. Answers with the app's path. */
export async function assemble({ name, id, version, out = release, helper, extensions }) {
  // The web client as the app runs it: the page, the server, and which module system they use.
  const bundled = join(desktopDir, 'web')
  rmSync(bundled, { recursive: true, force: true })
  cpSync(join(webDir, 'dist'), join(bundled, 'dist'), { recursive: true })
  cpSync(join(webDir, 'dist-server'), join(bundled, 'dist-server'), { recursive: true })
  // The page's build doesn't know what it's opened in.
  const licences = join(bundled, 'dist', 'licences.json')
  writeFileSync(licences, JSON.stringify(withParts(JSON.parse(readFileSync(licences, 'utf8')), partsAt([join(desktopDir, 'node_modules', 'electron')]))))
  writeFileSync(join(bundled, 'package.json'), JSON.stringify({ type: 'module' }) + '\n')
  const commit = spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: repository, encoding: 'utf8' }).stdout.trim() || 'local'
  writeFileSync(join(bundled, 'version.json'), JSON.stringify({ version, build: Number(appBuild ?? 0), commit }) + '\n')

  // @electron/packager answers with the folder it made, which holds the .app.
  const [outDir] = await packager({
    dir: desktopDir,
    out,
    overwrite: true,
    name,
    executableName: name,
    platform: 'darwin',
    arch: 'arm64',
    appBundleId: id,
    appCategoryType: 'public.app-category.productivity',
    appVersion: version,
    buildVersion: version,
    icon: makeIcon(),
    // The server inside runs from real files, with hono and ws beside it in node_modules.
    asar: false,
    prune: true,
    ignore: [/^\/(src|test|scripts|release|helper|extensions)(\/|$)/, /^\/out\/(icon|extensions|entitlements)/, /^\/(tsconfig\.json|eslint\.config\.js|\.npmrc|\.gitignore|AGENTS\.md|CLAUDE\.md)$/, /\.map$/],
    // Its extensions open the first, which is this app's alone. The second is Usual Bot's everywhere: setup codes, chats, copied links.
    protocols: extensions.length > 0 ? [{ name: 'Usual Bot', schemes: ['usualbotdesktop', 'usualbot'] }] : [],
    extendInfo: {
      NSMicrophoneUsageDescription: 'Usual Bot listens for voice notes, dictation and calls with your Bots.',
      // The helper asks, and macOS stops a program that asks without this.
      NSSpeechRecognitionUsageDescription: 'Turn what you say into message text, on this device when it can.',
      NSCameraUsageDescription: 'Usual Bot uses the camera when you scan something for a Bot.'
    }
  })
  const app = join(outDir, `${name}.app`)
  await closeFuses(app)
  // Chromium is made of hundreds of parts. Electron lists them in a page it leaves beside the app, which would stay behind.
  renameSync(join(outDir, 'LICENSES.chromium.html'), join(app, 'Contents', 'Resources', 'LICENSES.chromium.html'))
  // Beside the app's own program, so macOS counts what it asks for as the app's.
  if (helper) cpSync(helper, join(app, 'Contents', 'MacOS', 'usual-bot-helper'))
  for (const [path, place] of extensions) {
    const target = join(app, 'Contents', place)
    mkdirSync(target, { recursive: true })
    must('ditto', [path, join(target, path.slice(path.lastIndexOf('/') + 1))])
  }
  return app
}

/** `feed` is where it looks for updates (Services/updates). */
export function finish(app, { id, feed = null }) {
  const identity = process.env.USUALBOT_DESKTOP_SIGN?.trim() || null
  const signed = signApp(app, {
    identity,
    id,
    prepare(group) {
      // Read at launch by src/bundled.ts, and by each extension from its own Info.plist.
      writeFileSync(join(app, 'Contents', 'Resources', 'app', 'web', 'bundled.json'), JSON.stringify({ group, feed }) + '\n')
      for (const extension of ['PlugIns/Share.appex', 'PlugIns/Widget.appex', 'Extensions/Shortcuts.appex']) {
        const info = join(app, 'Contents', extension, 'Contents', 'Info.plist')
        if (group && existsSync(info)) must('plutil', ['-replace', 'UsualBotDesktopGroup', '-string', group, info])
      }
    }
  })
  return { ...signed, identity }
}
