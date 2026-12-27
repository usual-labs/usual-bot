// The app's Swift: the helper it runs beside itself (helper/) and Apple's extensions (extensions/).
// Each has its own rules about Xcode, so `pnpm dev` goes on without a helper it can't build.
import { spawnSync } from 'node:child_process'
import { existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { desktopDir, run } from './build.mjs'

const has = (command, args) => spawnSync(command, args, { stdio: 'ignore' }).status === 0

/** Answers with the program's path, or `null` where there's no Swift. */
export function buildHelper() {
  const dir = join(desktopDir, 'helper')
  if (process.platform !== 'darwin' || !has('xcrun', ['--find', 'swift'])) {
    console.warn('No Swift here, so Usual Bot Desktop runs without its helper: no key to hold and no selected text.')
    return null
  }
  run('swift', ['build', '-c', 'release', '--arch', 'arm64'], dir)
  return join(dir, '.build', 'release', 'usual-bot-helper')
}

/** Share, the widget and the Shortcuts action, unsigned: `[path, folder in Contents]`. Needs Xcode itself. */
export function buildExtensions({ id, version }) {
  if (!has('xcodebuild', ['-version'])) {
    console.warn('No Xcode here, so this app has no Share, widget or Shortcuts extension.')
    return []
  }
  const out = join(desktopDir, 'out', 'extensions')
  rmSync(out, { recursive: true, force: true })
  run(
    'xcodebuild',
    ['-quiet', '-project', 'UsualBotDesktopExtensions.xcodeproj', '-alltargets', '-configuration', 'Release', '-arch', 'arm64', `SYMROOT=${out}`, `OBJROOT=${join(out, 'obj')}`, `USUALBOT_DESKTOP_ID=${id}`, `MARKETING_VERSION=${version}`, `CURRENT_PROJECT_VERSION=${version}`, 'CODE_SIGNING_ALLOWED=NO', 'build'],
    join(desktopDir, 'extensions')
  )
  // App Intents run as ExtensionKit extensions, which macOS looks for in a folder of their own.
  return [
    ['Share.appex', 'PlugIns'],
    ['Widget.appex', 'PlugIns'],
    ['Shortcuts.appex', 'Extensions']
  ]
    .map(([name, folder]) => [join(out, 'Release', name), folder])
    .filter(([path]) => existsSync(path))
}
