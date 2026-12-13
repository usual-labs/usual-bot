// `pnpm package`: an arm64 Usual Bot Desktop.app in release/, signed ad hoc (no Developer ID, so no
// notarization), with the web client's built files inside. Not a DMG, and no auto-update.
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { packager } from '@electron/packager'
import { buildAll, desktopDir, webDir } from './build.mjs'

buildAll()

// The web client as the app runs it: the page, the server, and which module system they use.
const bundled = join(desktopDir, 'web')
rmSync(bundled, { recursive: true, force: true })
cpSync(join(webDir, 'dist'), join(bundled, 'dist'), { recursive: true })
cpSync(join(webDir, 'dist-server'), join(bundled, 'dist-server'), { recursive: true })
writeFileSync(join(bundled, 'package.json'), JSON.stringify({ type: 'module' }) + '\n')
const repository = join(desktopDir, '..')
const version = /MARKETING_VERSION\s*=\s*([\d.]+)/.exec(readFileSync(join(repository, 'Config', 'Shared.xcconfig'), 'utf8'))?.[1] ?? '0.0.0'
const commit = spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: repository, encoding: 'utf8' }).stdout.trim() || 'local'
writeFileSync(join(bundled, 'version.json'), JSON.stringify({ version, build: 0, commit }) + '\n')

// The Mac app's icon, from its asset catalog.
const iconset = join(desktopDir, 'out', 'icon.iconset')
rmSync(iconset, { recursive: true, force: true })
mkdirSync(iconset, { recursive: true })
const artwork = join(repository, 'App', 'Assets.xcassets', 'AppIcon.appiconset')
for (const [name, file] of [
  ['icon_16x16.png', 'icon-16.png'],
  ['icon_16x16@2x.png', 'icon-32.png'],
  ['icon_32x32.png', 'icon-32.png'],
  ['icon_32x32@2x.png', 'icon-64.png'],
  ['icon_128x128.png', 'icon-128.png'],
  ['icon_128x128@2x.png', 'icon-256.png'],
  ['icon_256x256.png', 'icon-256.png'],
  ['icon_256x256@2x.png', 'icon-512.png'],
  ['icon_512x512.png', 'icon-512.png'],
  ['icon_512x512@2x.png', 'icon-1024.png']
]) {
  cpSync(join(artwork, file), join(iconset, name))
}
const icon = join(desktopDir, 'out', 'icon.icns')
if (spawnSync('iconutil', ['-c', 'icns', iconset, '-o', icon], { stdio: 'inherit' }).status !== 0) process.exit(1)

const release = join(desktopDir, 'release')
rmSync(release, { recursive: true, force: true })
// @electron/packager answers with the folder it made, which holds the .app.
const [outDir] = await packager({
  dir: desktopDir,
  out: release,
  name: 'Usual Bot Desktop',
  executableName: 'Usual Bot Desktop',
  platform: 'darwin',
  arch: 'arm64',
  appBundleId: 'labs.usual.UsualBot.desktop',
  appCategoryType: 'public.app-category.productivity',
  appVersion: version,
  buildVersion: version,
  icon,
  // The server inside runs from real files, with hono and ws beside it in node_modules.
  asar: false,
  prune: true,
  ignore: [/^\/(src|test|scripts|release)(\/|$)/, /^\/out\/icon/, /^\/(tsconfig\.json|eslint\.config\.js|\.npmrc|\.gitignore)$/, /\.map$/],
  extendInfo: {
    NSMicrophoneUsageDescription: 'Usual Bot Desktop listens for voice notes, dictation and calls with your Bots.',
    NSCameraUsageDescription: 'Usual Bot Desktop uses the camera when you scan something for a Bot.'
  }
})
const appPath = join(outDir, 'Usual Bot Desktop.app')
// Ad hoc: macOS runs it on this Mac and keeps its microphone and Keychain answers for this build.
if (spawnSync('codesign', ['--force', '--deep', '--sign', '-', appPath], { stdio: 'inherit' }).status !== 0) process.exit(1)
if (spawnSync('codesign', ['--verify', '--deep', '--strict', '--verbose=2', appPath], { stdio: 'inherit' }).status !== 0) {
  console.error(`${appPath} isn’t signed as it should be.`)
  process.exit(1)
}
console.log(`Usual Bot Desktop is in ${appPath}`)
