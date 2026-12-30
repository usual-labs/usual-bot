/** The pointer and the grey under it come from `styles.css`, the same for every control. */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

const root = join(import.meta.dirname, '../../src')
const lines = readdirSync(root, { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('.tsx'))
  .flatMap((file) => readFileSync(join(root, file), 'utf8').split('\n').map((text, index) => ({ place: `${file}:${index + 1}`, text })))

it('no control sets the pointer or the arrow itself', () => {
  expect(lines.filter(({ text }) => /\bcursor-(pointer|default|not-allowed)\b/.test(text)).map(({ place }) => place)).toEqual([])
})

it('no hover names a colour that isn’t there', () => {
  const colours = new Set(['black', 'white', ...[...readFileSync(join(root, 'styles.css'), 'utf8').matchAll(/--color-([\w-]+):/g)].map((match) => match[1])])
  const missing = lines.flatMap(({ place, text }) => [...text.matchAll(/hover:bg-([a-z][a-z-]*)/g)].filter((match) => !colours.has(match[1])).map((match) => `${place} ${match[1]}`))
  expect(missing).toEqual([])
})
