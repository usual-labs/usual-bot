import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bytesFrom, fileNameFrom } from '../src/fileName.js'

test('a file from the page keeps to its own folder', () => {
  assert.equal(fileNameFrom('chart.png'), 'chart.png')
  assert.equal(fileNameFrom('../../Library/x.png'), 'x.png')
  assert.equal(fileNameFrom('..'), 'File')
  assert.equal(fileNameFrom('.zshrc'), 'zshrc')
  assert.equal(fileNameFrom('a:b/c\\d.pdf'), 'd.pdf')
  assert.equal(fileNameFrom(4), 'File')
})

test('only bytes are written', () => {
  assert.equal(bytesFrom('text'), null)
  assert.equal(bytesFrom(new Uint8Array(0)), null)
  assert.deepEqual(bytesFrom(new Uint8Array([1])), new Uint8Array([1]))
})
