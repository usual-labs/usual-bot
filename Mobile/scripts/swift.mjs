// Puts the SwiftUI app's files that the phone's modules use beside them, so nothing is written twice:
// what a Bot may do with the calendar and the rest, the lock, why Tailscale ended the app, and the built-in
// Tailscale with Usual's own build of TailscaleKit, at the address and checksum that app's package pins.
// None of it is committed here.
// Run by `pnpm install`; only a native build needs TailscaleKit, so no network is fine.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'

const here = join(import.meta.dirname, '../modules/tailnet/ios')
const tailnet = join(import.meta.dirname, '../../Packages/Tailnet')
copyFileSync(join(tailnet, 'Sources/Tailnet/Tailnet.swift'), join(here, 'Tailnet.swift'))

const kit = join(import.meta.dirname, '../../Packages/HermesKit/Sources/HermesKit')
for (const file of ['Phone/NativePhone', 'Phone/NativePhone+Reminders', 'Phone/NativePhone+Contacts', 'Phone/PhoneLocation', 'Phone/PhoneChoices', 'Gateway/JSONValue']) {
  copyFileSync(join(kit, `${file}.swift`), join(import.meta.dirname, '../modules/phone-data/ios', basename(`${file}.swift`)))
}

copyFileSync(join(kit, 'Stores/AppLock.swift'), join(import.meta.dirname, '../modules/app-lock/ios/AppLock.swift'))
copyFileSync(join(kit, 'Transport/BackgroundTime.swift'), join(here, 'BackgroundTime.swift'))
copyFileSync(join(kit, 'Diagnostics/GoCrash.swift'), join(import.meta.dirname, '../modules/trial-watch/ios/GoCrash.swift'))

const pins = readFileSync(join(tailnet, 'Package.swift'), 'utf8')
const url = /"(https:\/\/[^"]+\.xcframework\.zip)"/.exec(pins)?.[1]
const checksum = /checksum: "([0-9a-f]{64})"/.exec(pins)?.[1]
if (!url || !checksum) throw new Error('Packages/Tailnet/Package.swift no longer pins TailscaleKit the way this reads it.')

const framework = join(here, 'TailscaleKit.xcframework')
const stamp = join(framework, '.checksum')
if (process.platform === 'darwin' && !(existsSync(stamp) && readFileSync(stamp, 'utf8') === checksum)) {
  const folder = mkdtempSync(join(tmpdir(), 'tailscalekit-'))
  try {
    const response = await fetch(url)
    if (!response.ok) throw new Error(`GitHub answered ${response.status}.`)
    const zip = Buffer.from(await response.arrayBuffer())
    if (createHash('sha256').update(zip).digest('hex') !== checksum) throw new Error('What came isn’t the file the checksum names.')
    writeFileSync(join(folder, 'kit.zip'), zip)
    execFileSync('ditto', ['-x', '-k', join(folder, 'kit.zip'), folder])
    writeFileSync(join(folder, 'TailscaleKit.xcframework/.checksum'), checksum)
    rmSync(framework, { recursive: true, force: true })
    renameSync(join(folder, 'TailscaleKit.xcframework'), framework)
  } catch (error) {
    console.warn(`TailscaleKit isn’t here, so an iPhone build won’t work until \`node scripts/swift.mjs\` gets it. ${error.message}`)
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}
