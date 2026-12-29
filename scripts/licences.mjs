/**
 * What an app credits: every package whose code is in it, with its license's full text. Made from the
 * packages themselves, so nobody keeps a list: the Mac app's by its page's build (Web/vite.config.ts), the
 * iPhone app's by Mobile/scripts/licences.mjs.
 *
 * `{ parts: [{ name, licence, texts }], texts }`: a part's `texts` are places in the shared `texts`, because
 * dozens of packages have the very same one.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'

/** Licences an app may carry. Another one stops the build, for a person to read first. */
export const allowed = ['0BSD', 'Apache-2.0', 'BlueOak-1.0.0', 'BSD-2-Clause', 'BSD-3-Clause', 'BSL-1.0', 'CC0-1.0', 'ISC', 'MIT', 'MIT-0', 'MPL-2.0', 'OFL-1.1', 'Unicode-3.0', 'Unlicense', 'Zlib']

const isLicence = (name) => /^(licen[cs]e|copying|notice)([.-]|$)/i.test(name)

/** The folder of the package a file is in, or `null` for the app's own. */
export function packageOf(file) {
  const at = file.lastIndexOf('/node_modules/')
  if (at < 0) return null
  const inside = file.slice(at + '/node_modules/'.length).split('/')
  return join(file.slice(0, at), 'node_modules', ...inside.slice(0, inside[0].startsWith('@') ? 2 : 1))
}

/** A package's license files, and with `deep` those of the code it carries inside itself, but not its own packages'. */
function licenceFiles(folder, deep) {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name)
    if (entry.isFile()) return isLicence(entry.name) ? [path] : []
    return deep && entry.isDirectory() && entry.name !== 'node_modules' ? licenceFiles(path, deep) : []
  })
}

/** "MIT OR Apache-2.0" and the like: fine when one side of an OR is, or every side of an AND. */
export function isAllowed(licence) {
  const bare = licence.replace(/[()]/g, '')
  return bare.split(/\s+OR\s+/).some((side) => side.split(/\s+AND\s+/).every((one) => allowed.includes(one)))
}

function partAt(folder, deep) {
  const { name, license, licenses } = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'))
  const licence = (typeof license === 'object' ? license?.type : license) ?? licenses?.map(({ type }) => type).join(' AND ')
  return { name, licence: licence ?? '', texts: licenceFiles(folder, deep).sort().map((file) => readFileSync(file, 'utf8')) }
}

/** A text file of ours for code no package brings a license for: `MIT https://…` on its first line, then the text. */
export function partInFile(file) {
  const [first, ...rest] = readFileSync(file, 'utf8').split('\n')
  const [licence, source] = first.split(' ')
  return { name: basename(file, '.txt'), licence, texts: [`${source}\n${rest.join('\n')}`] }
}

/** Hermes's client is no package: it's copied into the repository (Web/vendor/hermes). */
export const hermesClient = () => ({ name: 'Hermes Agent’s client', licence: 'MIT', texts: [readFileSync(join(import.meta.dirname, '../Web/vendor/hermes/LICENSE'), 'utf8')] })

/** `deep` is for packages with native code: they carry other people's in their own folders. */
export function partsAt(folders, { deep = false } = {}) {
  return folders.filter((folder) => existsSync(join(folder, 'package.json')) && statSync(folder).isDirectory()).map((folder) => partAt(folder, deep))
}

/** The app's list. `parts` may name one twice: the bundle has two versions of it. */
export function licencesOf(parts) {
  const refused = parts.filter(({ licence }) => !isAllowed(licence))
  if (refused.length > 0) throw new Error(`Read these licenses before the app carries them, then add them to scripts/licences.mjs: ${refused.map(({ name, licence }) => `${name} (${licence || 'none named'})`).join(', ')}`)
  const texts = []
  const placeOf = (text) => {
    const clean = text.replace(/\r\n/g, '\n').trim()
    if (!texts.includes(clean)) texts.push(clean)
    return texts.indexOf(clean)
  }
  const byName = new Map()
  for (const part of [...parts].sort((a, b) => a.name.localeCompare(b.name, 'en') || a.licence.localeCompare(b.licence, 'en'))) {
    const places = part.texts.map(placeOf)
    const before = byName.get(part.name)
    if (before) before.texts = [...new Set([...before.texts, ...places])]
    else byName.set(part.name, { name: part.name, licence: part.licence, texts: [...new Set(places)] })
  }
  return { parts: [...byName.values()], texts }
}

/** `list` with more parts in it. */
export const withParts = (list, parts) => licencesOf([...list.parts.map((part) => ({ ...part, texts: part.texts.map((place) => list.texts[place]) })), ...parts])

/** The packages among a bundle's files, each once. */
export const packagesIn = (files) => [...new Set(files.map((file) => packageOf(file.replace(/^\0/, '').split('?')[0])).filter(Boolean))]

/** Another package, found from the folder of one that uses it. */
export function folderOf(name, from) {
  for (let place = from; place !== dirname(place); place = dirname(place)) if (existsSync(join(place, 'node_modules', name, 'package.json'))) return join(place, 'node_modules', name)
  throw new Error(`${name} isn’t installed for ${from}.`)
}
