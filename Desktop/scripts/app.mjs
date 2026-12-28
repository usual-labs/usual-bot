// Puts a Usual Bot Desktop.app together: the web client's built files, the app, its Swift helper and
// Apple's extensions. `pnpm package` and the update rehearsal both make theirs here.
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { packager } from '@electron/packager'
import { desktopDir, webDir } from './build.mjs'
import { closeFuses } from './fuses.mjs'
import { signApp } from './sign.mjs'

const repository = join(desktopDir, '..')
export const release = join(desktopDir, 'release')
/** `USUALBOT_VERSION`, as the web client's build takes it: updates tell versions apart by it. */
export const appVersion = process.env.USUALBOT_VERSION?.trim() || /MARKETING_VERSION\s*=\s*([\d.]+)/.exec(readFileSync(join(repository, 'Config', 'Shared.xcconfig'), 'utf8'))?.[1] || '0.0.0'

function must(command, args) {
  if (spawnSync(command, args, { stdio: 'inherit' }).status !== 0) process.exit(1)
}

/** The Mac app's icon, from its asset catalog. */
function makeIcon() {
  const iconset = join(desktopDir, 'out', 'icon.iconset')
  rmSync(iconset, { recursive: true, force: true })
  mkdirSync(iconset, { recursive: true })
  const artwork = join(repository, 'App', 'Assets.xcassets', 'AppIcon.appiconset')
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
  writeFileSync(join(bundled, 'package.json'), JSON.stringify({ type: 'module' }) + '\n')
  const commit = spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: repository, encoding: 'utf8' }).stdout.trim() || 'local'
  writeFileSync(join(bundled, 'version.json'), JSON.stringify({ version, build: 0, commit }) + '\n')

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
    // An extension opens it to say something is waiting; never the Mac app's own link type.
    protocols: extensions.length > 0 ? [{ name: 'Usual Bot Desktop', schemes: ['usualbotdesktop'] }] : [],
    extendInfo: {
      NSMicrophoneUsageDescription: 'Usual Bot Desktop listens for voice notes, dictation and calls with your Bots.',
      // The helper asks, and macOS stops a program that asks without this.
      NSSpeechRecognitionUsageDescription: 'Turn what you say into message text, on this device when it can.',
      NSCameraUsageDescription: 'Usual Bot Desktop uses the camera when you scan something for a Bot.'
    }
  })
  const app = join(outDir, `${name}.app`)
  await closeFuses(app)
  // Beside the app's own program, so macOS counts what it asks for as the app's.
  if (helper) cpSync(helper, join(app, 'Contents', 'MacOS', 'usual-bot-helper'))
  for (const [path, place] of extensions) {
    const target = join(app, 'Contents', place)
    mkdirSync(target, { recursive: true })
    must('ditto', [path, join(target, path.slice(path.lastIndexOf('/') + 1))])
  }
  return app
}

/** `feed` is where it looks for updates; `demo` keeps it to the demo, whatever it's opened with. */
export function finish(app, { id, feed = null, demo = false }) {
  const identity = process.env.USUALBOT_DESKTOP_SIGN?.trim() || null
  const signed = signApp(app, {
    identity,
    id,
    prepare(shared) {
      // The rehearsal's demo has no extensions, and must stay out of the real one's shared folder.
      const group = existsSync(join(app, 'Contents', 'PlugIns')) ? shared : null
      // Read at launch by src/bundled.ts, and by each extension from its own Info.plist.
      writeFileSync(join(app, 'Contents', 'Resources', 'app', 'web', 'bundled.json'), JSON.stringify({ group, feed, demo }) + '\n')
      for (const extension of ['PlugIns/Share.appex', 'PlugIns/Widget.appex', 'Extensions/Shortcuts.appex']) {
        const info = join(app, 'Contents', extension, 'Contents', 'Info.plist')
        if (group && existsSync(info)) must('plutil', ['-replace', 'UsualBotDesktopGroup', '-string', group, info])
      }
    }
  })
  return { ...signed, identity }
}
