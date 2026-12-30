// Makes the web pages the app shows inside itself into files Metro can take, as text: GPT-Live's call,
// from Web/artwork, a Bot's computer, drawn by noVNC, and the face on the update screen. Also this build's numbers. Run by `pnpm install`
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

// A closing tag inside a string would end the script early.
const bundled = (from, format) => buildSync({ ...from, bundle: true, minify: true, write: false, format, target: 'safari18', legalComments: 'inline', charset: 'utf8' }).outputFiles[0].text.replaceAll('</script', '<\\/script')
const screen = readFileSync(join(here, 'src/pages/screen.html'), 'utf8')
if (!screen.includes('/* screen.js */')) throw new Error('screen.html has no place for screen.js any more.')
keep('screen', screen.replace('/* screen.js */', () => bundled({ entryPoints: [join(here, 'src/pages/screen.js')] }, 'esm')))

// `show(scene, from)` draws her and says so; called again, she goes on to that scene.
const her = `import { mount } from './figure.js'
let drawn = null
window.show = (scene, from) => {
  if (!drawn) {
    drawn = mount(document.body, from.scene, from.at)
    requestAnimationFrame(() => window.ReactNativeWebView.postMessage('drawn'))
  }
  drawn.to(scene)
}`
keep('her', `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0;height:100%;overflow:hidden;background:transparent}</style><body></body><script>${bundled({ stdin: { contents: her, resolveDir: join(resources, 'updating') } }, 'iife')}</script>`)

// The last release may have been made on another machine.
const isPublishing = process.argv.includes('--publishing')
if (isPublishing) execFileSync('git', ['fetch', '--quiet', '--tags', 'origin'], { cwd: here, stdio: 'inherit' })
writeFileSync(join(made, 'numbers.ts'), `// Made by scripts/pages.mjs.\nexport const numbers: { version: string; build: string | null; plugin: { version: string; ref: string | null } } = ${JSON.stringify(isPublishing ? numbersToPublish() : releaseNumbers())}\n`)
