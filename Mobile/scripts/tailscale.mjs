// Gets TailscaleKit, which Built-in Tailscale is made from: Usual's own build of tailscale/libtailscale
// (usual-labs/tailscalekit-build), at the address and checksum in modules/tailnet/tailscalekit.json. The
// release notes there give the next ones. It isn't committed here.
// Run by `pnpm install`; only a native build needs it, so no network is fine.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const module = join(import.meta.dirname, '../modules/tailnet')
const { url, checksum } = JSON.parse(readFileSync(join(module, 'tailscalekit.json'), 'utf8'))

const framework = join(module, 'ios/TailscaleKit.xcframework')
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
    console.warn(`TailscaleKit isn’t here, so an iPhone build won’t work until \`node scripts/tailscale.mjs\` gets it. ${error.message}`)
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}
