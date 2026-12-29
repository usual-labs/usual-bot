/** When the app has to be moved before it can update (src/place.ts). */
import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, rmdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { it } from 'node:test'
import { isStuck } from '../src/place.js'

it('is only where nothing can be put in its place: a disk image, not Applications or a folder of yours', () => {
  const folder = mkdtempSync(join(tmpdir(), 'usual-bot-place-'))
  const bundle = join(folder, 'Usual Bot.app')
  try {
    assert.equal(isStuck(bundle, false), false)
    // As a disk image is.
    chmodSync(folder, 0o555)
    assert.equal(isStuck(bundle, false), true)
    // An account that isn't an administrator's.
    assert.equal(isStuck(bundle, true), false)
  } finally {
    chmodSync(folder, 0o755)
    rmdirSync(folder)
  }
})
