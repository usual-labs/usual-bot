import assert from 'node:assert/strict'
import { test } from 'node:test'
import { photoLine } from '../src/mac/photoLines.js'
import { pictureable } from '../src/mac/views.js'

const source = (id: string, name: string) => ({ id, name, icon: null })

test('offers other apps’ windows by title, then the screen', () => {
  const views = pictureable([source('screen:1:0', 'Entire screen'), source('window:41:0', 'Ferry times'), source('window:42:0', 'Usual Bot'), source('window:43:0', ' ')], ['window:42:1'])
  assert.deepEqual(views.map(({ id, name, kind }) => [id, name, kind]), [
    ['window:41:0', 'Ferry times', 'window'],
    ['screen:1:0', 'Whole Screen', 'screen']
  ])
})

test('numbers the screens when there are two, and keeps the menu short', () => {
  const windows = Array.from({ length: 30 }, (_, index) => source(`window:${index}:0`, `Window ${index}`))
  const views = pictureable([...windows, source('screen:1:0', ''), source('screen:2:0', '')], [])
  assert.equal(views.length, 14)
  assert.deepEqual(views.slice(-2).map(({ name }) => name), ['Screen 1', 'Screen 2'])
})

test('reads the photo picker’s lines, and takes no path out of its folder', () => {
  assert.deepEqual(photoLine('{"coming":2}'), { coming: 2 })
  assert.deepEqual(photoLine('{"files":[{"file":"0.jpeg","name":"IMG_1.jpeg"},{"file":"../x","name":"x"}],"failed":1}'), { files: [{ file: '0.jpeg', name: 'IMG_1.jpeg' }], failed: 1 })
  assert.equal(photoLine('Warning: something'), null)
})
