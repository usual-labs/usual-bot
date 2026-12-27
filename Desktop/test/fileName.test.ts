import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bytesFrom, fileNameFrom, quarantineMark, webAddressFrom } from '../src/fileName.js'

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

test('only a web address is shared', () => {
  assert.equal(webAddressFrom('https://hermes.example.com/a?b=c'), 'https://hermes.example.com/a?b=c')
  assert.equal(webAddressFrom('file:///etc/hosts'), null)
  assert.equal(webAddressFrom('not one'), null)
  assert.equal(webAddressFrom(null), null)
})

test('a file handed to another app is marked as downloaded', () => {
  assert.equal(quarantineMark(1_800_000_000_000), '0081;6b49d200;Usual Bot;')
})
