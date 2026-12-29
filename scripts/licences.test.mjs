import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { isAllowed, licencesOf, packageOf, packagesIn, partInFile, partsAt } from './licences.mjs'

function folder(t, files) {
  const root = mkdtempSync(join(tmpdir(), 'licences-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(root, path, '..'), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  return root
}

test('a file belongs to the innermost package', () => {
  assert.equal(packageOf('/app/Web/src/main.tsx'), null)
  assert.equal(packageOf('/app/node_modules/idb/build/index.js'), '/app/node_modules/idb')
  assert.equal(packageOf('/app/node_modules/.pnpm/a@1/node_modules/@scope/b/x/y.js'), '/app/node_modules/.pnpm/a@1/node_modules/@scope/b')
  assert.deepEqual(packagesIn(['\0/a/node_modules/b/c.js?v=1', '/a/node_modules/b/d.js', '/a/src/e.ts']), ['/a/node_modules/b'])
})

test('one text shared by many is kept once, and two versions of a package are one line', (t) => {
  const root = folder(t, {
    'a/package.json': '{"name":"a","license":"MIT"}',
    'a/LICENSE': 'Same\r\n',
    'b/package.json': '{"name":"b","license":"MIT"}',
    'b/LICENSE.md': 'Same',
    'b2/package.json': '{"name":"b","license":"MIT"}',
    'b2/LICENSE': 'Newer'
  })
  const list = licencesOf(partsAt(['b2', 'b', 'a'].map((name) => join(root, name))))
  assert.deepEqual(list.texts, ['Same', 'Newer'].sort((x, y) => list.texts.indexOf(x) - list.texts.indexOf(y)))
  assert.deepEqual(list.parts.map(({ name, texts }) => [name, texts.map((place) => list.texts[place]).sort()]), [['a', ['Same']], ['b', ['Newer', 'Same']]])
})

test('native packages bring the licenses of what they carry, but not their packages’', (t) => {
  const root = folder(t, { 'p/package.json': '{"name":"p","license":"MIT"}', 'p/LICENSE': 'Own', 'p/cpp/engine/LICENSE': 'Engine', 'p/node_modules/q/LICENSE': 'Theirs', 'p/licenses.js': 'code' })
  assert.deepEqual(partsAt([join(root, 'p')], { deep: true })[0].texts.sort(), ['Engine', 'Own'])
  assert.deepEqual(partsAt([join(root, 'p')])[0].texts, ['Own'])
})

test('a license nobody has read stops the build', (t) => {
  assert.ok(isAllowed('(MIT OR GPL-3.0)'))
  assert.ok(!isAllowed('MIT AND GPL-3.0'))
  assert.ok(!isAllowed(''))
  const root = folder(t, { 'p/package.json': '{"name":"p","license":"GPL-3.0"}', 'q/package.json': '{"name":"q"}' })
  assert.throws(() => licencesOf(partsAt([join(root, 'p'), join(root, 'q')])), /p \(GPL-3\.0\), q \(none named\)/)
})

test('a text file says its license and source on its first line', (t) => {
  const root = folder(t, { 'libwebp.txt': 'BSD-3-Clause https://example.com/libwebp\n\nCopyright\n' })
  assert.deepEqual(partInFile(join(root, 'libwebp.txt')), { name: 'libwebp', licence: 'BSD-3-Clause', texts: ['https://example.com/libwebp\n\nCopyright\n'] })
})
