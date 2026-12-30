/** What this device keeps of artifacts: pages, and the pictures on their tiles (src/model/artifacts/copies.ts). */
import 'fake-indexeddb/auto'
import { expect, it } from 'vitest'
import { ArtifactCopies, type ArtifactCopy, ArtifactPictures, copyKey } from '@/model/artifacts/copies'

const copy = { version: 1, artifact: { id: 'board' }, page: '<p>', answers: [], at: 1 } as unknown as ArtifactCopy
const light = new Uint8Array([1, 2, 3])
const board = copyKey('gw', 'fable', 'board')

it('keeps a picture beside its page, and neither is taken for the other', async () => {
  const [copies, pictures] = [new ArtifactCopies('beside'), new ArtifactPictures('beside')]
  await pictures.save(board, { light })
  expect([await copies.load(board), await pictures.load(board)]).toEqual([null, { light }])
  await copies.save(board, copy)
  expect([(await copies.load(board))?.page, await pictures.load(board)]).toEqual(['<p>', { light }])
})

it('deletes both with the artifact, and with its gateway', async () => {
  const [copies, pictures] = [new ArtifactCopies('goes'), new ArtifactPictures('goes')]
  const [chart, elsewhere] = [copyKey('gw', 'fable', 'chart'), copyKey('other', 'fable', 'board')]
  for (const key of [board, chart, elsewhere]) {
    await copies.save(key, copy)
    await pictures.save(key, { light })
  }
  const left = async () => Promise.all([board, chart, elsewhere].map(async (key) => [await copies.load(key), await pictures.load(key)].filter((kept) => kept !== null).length))
  await copies.delete(board)
  expect(await left()).toEqual([0, 2, 2])
  await copies.forgetGateway('gw')
  expect(await left()).toEqual([0, 0, 2])
  await copies.keepOnly([])
  expect(await left()).toEqual([0, 0, 0])
})
