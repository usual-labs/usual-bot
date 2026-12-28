// Signs a packaged app from the inside out: every program in it, then the app. With a certificate
// (`USUALBOT_DESKTOP_SIGN`, its name or SHA-1) it gets the hardened runtime, what that has to allow,
// and the app group it shares with its extensions. Without one it's signed ad hoc, for this Mac.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { desktopDir } from './build.mjs'

function codesign(args) {
  const result = spawnSync('codesign', args, { encoding: 'utf8' })
  if (result.status !== 0) {
    console.error(result.stderr)
    process.exit(result.status ?? 1)
  }
  return result.stderr + result.stdout
}

const sandbox = 'com.apple.security.app-sandbox'
const groups = 'com.apple.security.application-groups'
const jit = 'com.apple.security.cs.allow-jit'
/** Under the hardened runtime macOS refuses these without asking, whatever Info.plist says. */
const devices = { 'com.apple.security.device.audio-input': true, 'com.apple.security.device.camera': true }

function entitlements(name, values) {
  const dir = join(desktopDir, 'out', 'entitlements')
  mkdirSync(dir, { recursive: true })
  const path = join(dir, `${name}.plist`)
  const lines = Object.entries(values).map(([key, value]) => `  <key>${key}</key>\n  ${Array.isArray(value) ? `<array>${value.map((item) => `<string>${item}</string>`).join('')}</array>` : '<true/>'}`)
  writeFileSync(path, `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict>\n${lines.join('\n')}\n</dict></plist>\n`)
  return path
}

/** The certificate's team, read from something it signed: nothing about it is written in the repository. */
export function teamOf(path) {
  const team = /^TeamIdentifier=([A-Z0-9]{10})$/m.exec(codesign(['--display', '--verbose=2', path]))
  return team?.[1] ?? null
}

/** Whether `identity` (a name or SHA-1) is a Developer ID: an app other people download. */
export function isDeveloperId(identity) {
  const { stdout } = spawnSync('security', ['find-identity', '-v', '-p', 'codesigning'], { encoding: 'utf8' })
  return stdout.split('\n').some((line) => line.includes('"Developer ID Application:') && line.toLowerCase().includes(identity.toLowerCase()))
}

const list = (dir, wanted) => (existsSync(dir) ? readdirSync(dir).filter(wanted).map((name) => join(dir, name)) : [])

/**
 * `prepare(group)` runs once the team is known and before anything else is signed: what goes in the
 * app because of it has to be there first.
 */
export function signApp(appPath, { identity, id, prepare }) {
  const contents = join(appPath, 'Contents')
  const helper = join(contents, 'MacOS', 'usual-bot-helper')
  // Notarizing wants Apple's timestamp, which needs the network; a development certificate has no use for one.
  const how = identity ? ['--force', '--options', 'runtime', isDeveloperId(identity) ? '--timestamp' : '--timestamp=none', '--sign', identity] : ['--force', '--sign', '-']
  const sign = (path, allowed, extra = []) => codesign([...how, ...(identity && allowed ? ['--entitlements', allowed] : []), ...extra, path])

  // The first signature says whose certificate it is. Electron's own helper apps are `<id>.helper`.
  const first = existsSync(helper) ? helper : join(contents, 'Frameworks', 'Mantle.framework')
  sign(first, null, first === helper ? ['--identifier', `${id}.mac-helper`] : [])
  const team = identity ? teamOf(first) : null
  const group = team && `${team}.usualbotdesktop`
  prepare(group)
  // The helper has macOS make the shared folder, which it does only for a program signed with the group.
  if (group && first === helper) sign(helper, entitlements('helper', { [groups]: [group] }), ['--identifier', `${id}.mac-helper`])

  const frameworks = join(contents, 'Frameworks')
  const electron = join(frameworks, 'Electron Framework.framework', 'Versions', 'A')
  for (const path of [...list(join(electron, 'Libraries'), (name) => name.endsWith('.dylib')), ...list(join(electron, 'Helpers'), () => true), join(frameworks, 'Squirrel.framework', 'Versions', 'A', 'Resources', 'ShipIt')]) if (existsSync(path)) sign(path)
  for (const path of list(frameworks, (name) => name.endsWith('.framework'))) sign(path)
  const drawing = entitlements('drawing', { [jit]: true })
  // Chromium's sound runs in the plain helper, which has to be let near the microphone too.
  const listening = entitlements('listening', { [jit]: true, ...devices })
  for (const path of list(frameworks, (name) => name.endsWith('.app'))) sign(path, /\((GPU|Renderer|Plugin)\)\.app$/.test(basename(path)) ? drawing : listening)
  const shared = { [sandbox]: true, ...(group && { [groups]: [group] }) }
  const extension = entitlements('extension', shared)
  // The Share menu's reads the files you share.
  const sharing = entitlements('sharing', { ...shared, 'com.apple.security.files.user-selected.read-only': true })
  for (const folder of ['PlugIns', 'Extensions']) for (const path of list(join(contents, folder), (name) => name.endsWith('.appex'))) sign(path, basename(path) === 'Share.appex' ? sharing : extension)
  sign(appPath, entitlements('app', { [jit]: true, ...devices, ...(group && { [groups]: [group] }) }))

  codesign(['--verify', '--deep', '--strict', '--verbose=2', appPath])
  return { group }
}
