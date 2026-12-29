// Makes the web pages the app shows inside itself into files Metro can take, as text: GPT-Live's call,
// from Web/artwork, and a Bot's computer, drawn by noVNC. Also this build's numbers. Run by `pnpm install`
// and before a publish; what it makes isn't committed.
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { buildSync } from 'esbuild'
import { numbersToPublish, releaseNumbers } from '../../scripts/release-numbers.mjs'

const here = join(import.meta.dirname, '..')
const resources = join(here, '..', 'Web/artwork')
const made = join(here, 'src/pages/made')
mkdirSync(made, { recursive: true })

const keep = (name, page) => writeFileSync(join(made, `${name}.ts`), `// Made by scripts/pages.mjs.\nexport const page: string = ${JSON.stringify(page)}\n`)

const wire = readFileSync(join(resources, 'live-wire.js'), 'utf8')
const call = readFileSync(join(resources, 'live-call.html'), 'utf8')
if (!call.includes('/* live-wire.js */')) throw new Error('live-call.html has no place for live-wire.js any more.')
// The page speaks to a handler named `live`; React Native's web view has one of its own that takes text.
const post = 'window.webkit.messageHandlers.live.postMessage({ type, ...body })'
if (!call.includes(post)) throw new Error('live-call.html talks to the app another way now.')
keep('live', call.replace('/* live-wire.js */', () => wire).replace(post, 'window.ReactNativeWebView.postMessage(JSON.stringify({ type, ...body }))'))

const { outputFiles } = buildSync({ entryPoints: [join(here, 'src/pages/screen.js')], bundle: true, minify: true, write: false, format: 'esm', target: 'safari18', legalComments: 'inline' })
const screen = readFileSync(join(here, 'src/pages/screen.html'), 'utf8')
if (!screen.includes('/* screen.js */')) throw new Error('screen.html has no place for screen.js any more.')
// A closing tag inside a string would end the script early.
keep('screen', screen.replace('/* screen.js */', () => outputFiles[0].text.replaceAll('</script', '<\\/script')))

// The last release may have been made on another machine.
const isPublishing = process.argv.includes('--publishing')
if (isPublishing) execFileSync('git', ['fetch', '--quiet', '--tags', 'origin'], { cwd: here, stdio: 'inherit' })
writeFileSync(join(made, 'numbers.ts'), `// Made by scripts/pages.mjs.\nexport const numbers: { version: string; build: string | null; plugin: { version: string; ref: string | null } } = ${JSON.stringify(isPublishing ? numbersToPublish() : releaseNumbers())}\n`)
