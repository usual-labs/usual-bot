// In Usual Bot an ellipsis means something is still going on ("Connecting…") or text was cut short.
// Nothing you press and no field hint ends in one (docs/guides/writing.md). Checked in the words both apps
// show: a string starting with a capital that ends in "…" without a word ending in -ing.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

const root = join(import.meta.dirname, '..')
/** A list cut short, and waiting for you to press something. */
const fine = ['OpenClaw, Grok Bot, OpenBot…', 'Press shortcut…']

export const endingInEllipsis = (source) =>
  source
    .split('\n')
    .filter((line) => !/^\s*(\/\/|\/?\*)/.test(line))
    .flatMap((line) => [...line.matchAll(/(["'`])([A-Z][^"'`]*?(?:…|\.\.\.))\1|>\s*([A-Z][^<>{}]*(?:…|\.\.\.))\s*</g)].map((match) => match[2] ?? match[3]))
    .filter((words) => !/[A-Za-z]{3,}ing\b/.test(words) && !fine.includes(words))

test('finds a button that ends in an ellipsis, and nothing still going on', () => {
  assert.deepEqual(endingInEllipsis(`<Row label="Rename…" /> <Text>Ask Hermes…</Text>\n// 'Delete…'\nconst busy = 'Connecting…'`), ['Rename…', 'Ask Hermes…'])
})

test('no button, menu or field hint in the apps ends in an ellipsis', () => {
  const files = execFileSync('git', ['ls-files', '--', 'Web/src', 'Desktop/src', 'Mobile/src'], { cwd: root, encoding: 'utf8' }).split('\n').filter((file) => /\.tsx?$/.test(file) && !file.startsWith('Web/src/demo/'))
  assert.deepEqual(files.flatMap((file) => endingInEllipsis(readFileSync(join(root, file), 'utf8')).map((words) => `${file}: ${words}`)), [])
})
