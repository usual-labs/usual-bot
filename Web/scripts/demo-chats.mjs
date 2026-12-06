#!/usr/bin/env node
// Copies the demo's long Bot Chats from HermesKit (written there by scripts/demo-chats.py) into
// src/demo/chats as JSON, which the web demo loads when it starts. The Swift files are the source:
// run this after scripts/demo-chats.py.
//
// Usage: node scripts/demo-chats.mjs
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const web = join(dirname(fileURLToPath(import.meta.url)), '..')
const swift = join(web, '../Packages/HermesKit/Sources/HermesKit/Stores/DemoChats')

for (const name of ['forge', 'ops', 'scribe', 'tutor']) {
  const source = readFileSync(join(swift, `DemoChats+${name[0].toUpperCase()}${name.slice(1)}.swift`), 'utf8')
  const start = source.indexOf('##"""')
  const end = source.lastIndexOf('"""##')
  if (start < 0 || end < start) throw new Error(`${name}: no history literal`)
  const rows = JSON.parse(source.slice(start + 5, end).trim())
  writeFileSync(join(web, 'src/demo/chats', `${name}.json`), JSON.stringify(rows))
  console.log(`${name}: ${rows.length} rows`)
}
