/**
 * Puts what iPhones are offered now in `public/`. A deploy replaces everything there is, so one without this
 * would take the quick updates away from phones that count on them. Any Mac can publish or deploy after it.
 * `pnpm publish-update` in Mobile/ does this itself. Before a deploy by hand: `node live.mjs`.
 *
 * Nothing the service says is trusted: what isn't signed with the app's key, or isn't what its name says, stops it.
 */
import { createHash, createPublicKey, createVerify } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { signedIn } from '../../Mobile/scripts/offers.mjs'

export const filesOf = ({ launchAsset, assets }) => [launchAsset, ...assets].map(({ url }) => basename(url))
const headers = '/files/*\n  Cache-Control: public, max-age=31536000, immutable\n'

/** Answers with what's published for each native build: as `Mobile/scripts/offers.mjs` makes it, by its runtime. */
export async function bringLive({ origin, certificate, folder }) {
  const ask = async () => {
    const answer = await fetch(`${origin}/published`)
    if (!answer.ok) throw new Error(`${origin} didn’t say what phones are offered now (${answer.status}), so publishing could take it from them. Nothing was changed.`)
    return answer.json()
  }
  const newest = (answers) => answers.map(({ manifest }) => JSON.parse(manifest).createdAt).sort().at(-1) ?? ''
  // Promoting a beta makes nothing newer, but everyone's newest is.
  const newestIn = (published) => `${newest(published.flatMap(signedIn))} ${newest(published.filter(({ manifest }) => manifest))}`
  // For a minute or so after a deploy, parts of Cloudflare still answer with what was there before.
  const [published] = (await Promise.all(Array.from({ length: 8 }, ask))).sort((a, b) => newestIn(b).localeCompare(newestIn(a)))

  const byRuntime = new Map()
  for (const one of published) {
    const signed = signedIn(one).map(({ manifest, signature }) => {
      const [, sig] = /sig="([^"]+)"/.exec(signature ?? '') ?? []
      if (!sig || !createVerify('RSA-SHA256').update(manifest).verify(certificate, sig, 'base64')) throw new Error('What phones are offered now isn’t signed with the app’s key. Nothing was changed.')
      return JSON.parse(manifest)
    })
    const runtime = signed[0]?.runtimeVersion
    if (!runtime || !/^[\w-]{1,100}$/.test(runtime)) throw new Error('What phones are offered now is for no build there could be. Nothing was changed.')
    byRuntime.set(runtime, { one, names: signed.flatMap(filesOf) })
  }

  // Beside the old one until it's all here, so stopping halfway changes nothing.
  const next = `${folder}.next`
  rmSync(next, { recursive: true, force: true })
  for (const inside of ['files', 'manifests/ios']) mkdirSync(join(next, inside), { recursive: true })
  await Promise.all(
    [...new Set([...byRuntime.values()].flatMap(({ names }) => names))].map(async (name) => {
      const here = join(folder, 'files', name)
      const bytes = existsSync(here) ? readFileSync(here) : await download(`${origin}/files/${name}`)
      if (createHash('sha256').update(bytes).digest('hex') !== name.split('.')[0]) throw new Error(`${name.slice(0, 12)}… isn’t what it should be. Nothing was changed.`)
      writeFileSync(join(next, 'files', name), bytes)
    })
  )
  for (const [runtime, { one }] of byRuntime) writeFileSync(join(next, 'manifests/ios', `${runtime}.json`), JSON.stringify(one))
  writeFileSync(join(next, 'manifests/list.json'), JSON.stringify([...byRuntime.keys()].map((runtime) => ({ platform: 'ios', runtime }))))
  writeFileSync(join(next, '_headers'), headers)
  rmSync(folder, { recursive: true, force: true })
  renameSync(next, folder)
  return new Map([...byRuntime].map(([runtime, { one }]) => [runtime, one]))
}

async function download(url) {
  const answer = await fetch(url)
  if (!answer.ok) throw new Error(`A file phones need didn’t come (${answer.status}). Nothing was changed. Try again.`)
  return Buffer.from(await answer.arrayBuffer())
}

/** Where the app looks for quick updates, and whose signature it takes. */
export function whatTheAppTrusts(mobile) {
  const { updates } = JSON.parse(readFileSync(join(mobile, 'app.json'), 'utf8')).expo
  return { origin: new URL(updates.url).origin, certificate: createPublicKey(readFileSync(join(mobile, updates.codeSigningCertificate))) }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const here = dirname(fileURLToPath(import.meta.url))
  try {
    const live = await bringLive({ ...whatTheAppTrusts(join(here, '../../Mobile')), folder: join(here, 'public') })
    console.log(`public/ has what’s live: ${live.size === 1 ? 'one native build' : `${live.size} native builds`}.`)
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
