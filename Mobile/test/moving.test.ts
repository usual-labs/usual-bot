/** The one time this app starts with what the SwiftUI app kept, on made-up things that app's own code wrote (`oldApp.json`). */
import { File, Paths } from 'expo-file-system'
import * as SecureStore from 'expo-secure-store'
import { AppState } from 'react-native'
import type { OldFiles } from '@/model/moveOver'
import { sampleFiles } from '../../Web/tests/fixtures/moveOverSample'
import { beginWith } from '../src/moving/begin'
import { doneKey } from '../src/moving/move'
import { KeptText } from '../src/phone/keptText'
import { KeychainState } from '../src/phone/signIns'
import oldApp from './oldApp.json'

const mockOld: { files: OldFiles | null; isLocked: boolean; breaks: boolean } = { files: null, isLocked: false, breaks: false }
jest.mock('../modules/old-app', () => ({
  native: {
    state: () => (mockOld.isLocked ? 'locked' : mockOld.files ? 'some' : 'none'),
    read: async () => {
      if (mockOld.isLocked || mockOld.breaks) throw new Error('It can’t be read.')
      return JSON.stringify(mockOld.files)
    },
    clear: async () => void (mockOld.files = null)
  }
}))

const { files, keychain } = (globalThis as unknown as { phoneKeeps: { files: Map<string, string>; keychain: Map<string, string> } }).phoneKeeps
const today = oldApp as OldFiles
const home = 'http://100.101.102.103:9119'
/** As it was before there could be two gateways, and before quotes were kept. */
const older: OldFiles = { defaults: { gatewayAddress: home }, drafts: { [Object.keys(today.drafts)[0]!]: JSON.stringify({ default: 'An older draft' }) }, signIns: { [home]: today.signIns![home]! } }

let become: (state: string) => void
beforeEach(() => {
  files.clear()
  keychain.clear()
  Object.assign(mockOld, { files: null, isLocked: false, breaks: false })
  // Each start reads what's on the phone anew.
  Object.assign(globalThis, { localStorage: new KeptText('local.json') })
  AppState.currentState = 'active'
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, listener) => {
    become = (state) => {
      AppState.currentState = state as never
      listener(state as never)
    }
    return { remove: () => {} } as never
  })
})

/** The app starts, on a phone that keeps what it kept. Whether it had begun by itself, and what it began with. */
async function started() {
  const text = new KeptText('local.json')
  Object.assign(globalThis, { localStorage: text })
  let begun = 0
  beginWith(() => void begun++)
  const atOnce = begun === 1
  for (let turn = 0; turn < 50; turn++) await new Promise((resolve) => setTimeout(resolve, 0))
  await text.saved().catch(() => undefined)
  return { atOnce, begun: () => begun }
}

async function arrived() {
  const text = new KeptText('local.json')
  const { gateways } = await new KeychainState().read()
  const drafts = gateways.map(({ id }) => JSON.parse(text.getItem(`usualbot.drafts.${id}`) ?? '{}') as { texts?: object; outbox?: Record<string, unknown[]> })
  return {
    gateways: gateways.length,
    signedIn: gateways.filter(({ tokens }) => tokens).length,
    drafts: drafts.reduce((sum, { texts }) => sum + Object.keys(texts ?? {}).length, 0),
    unsent: drafts.reduce((sum, { outbox }) => sum + Object.values(outbox ?? {}).flat().length, 0)
  }
}
const everything = { gateways: 2, signedIn: 2, drafts: 2, unsent: 3 }

test('a new phone starts at once', async () => {
  expect((await started()).atOnce).toBe(true)
  expect([...keychain.keys(), ...files.keys()]).toEqual([])
})

test('brings everything over before it starts, and deletes the old things at the start after', async () => {
  mockOld.files = structuredClone({ ...today, phones: { [home]: JSON.stringify({ id: 'usual-1', token: 'secret' }) } })
  const first = await started()
  expect([first.atOnce, first.begun()]).toEqual([false, 1])
  expect(await arrived()).toEqual(everything)
  expect(JSON.parse((await SecureStore.getItemAsync('phoneAccess.made-up-home'))!)).toEqual({ id: 'usual-1', token: 'secret' })
  expect(mockOld.files).not.toBeNull()

  expect((await started()).atOnce).toBe(true)
  expect(mockOld.files).toBeNull()
  expect(await arrived()).toEqual(everything)
  expect(new KeptText('local.json').getItem(doneKey)).toBeNull()
})

test('brings over what a much older version kept, and a busy year’s 400 chats', async () => {
  mockOld.files = structuredClone(older)
  await started()
  expect(await arrived()).toEqual({ gateways: 1, signedIn: 1, drafts: 1, unsent: 0 })
  files.clear()
  keychain.clear()
  mockOld.files = await sampleFiles(400)
  await started()
  expect(await arrived()).toEqual({ gateways: 2, signedIn: 0, drafts: 401, unsent: 3 })
})

test('goes on where it was stopped, and writes over nothing you did since', async () => {
  mockOld.files = structuredClone(today)
  // Stopped once the sign-ins were in: the rest isn't on the phone.
  const write = jest.spyOn(File.prototype, 'write').mockImplementation(() => {
    throw new Error('Stopped.')
  })
  const said = jest.spyOn(console, 'warn').mockImplementation(() => {})
  await started()
  write.mockRestore()
  said.mockRestore()
  expect(await arrived()).toEqual({ ...everything, drafts: 0, unsent: 0 })
  // It started without, and you wrote something.
  const text = new KeptText('local.json')
  text.setItem('usualbot.drafts.made-up-home', JSON.stringify({ texts: { default: 'Newer' } }))
  await text.saved()

  await started()
  expect(JSON.parse(new KeptText('local.json').getItem('usualbot.drafts.made-up-home')!)).toEqual({ texts: { default: 'Newer' } })
  expect((await arrived()).gateways).toBe(2)
  expect(new KeptText('local.json').getItem(doneKey)).not.toBeNull()
})

test('brings the rest when a file of drafts is damaged', async () => {
  mockOld.files = { ...today, drafts: { [Object.keys(today.drafts)[0]!]: '{"texts":{"default":"Not fin' } }
  await started()
  expect(await arrived()).toEqual({ ...everything, drafts: 0, unsent: 0 })
})

test('nothing reads what’s kept before it’s all there', () => {
  const read = jest.spyOn(KeptText.prototype, 'getItem')
  jest.isolateModules(() => {
    // What `index.ts` loads itself.
    for (const name of ['phone/globals', 'phone/network', 'phone/speech', 'moving/begin', 'Root', 'watch/recorder']) require(`../src/${name}`)
  })
  expect(read.mock.calls).toEqual([])
  read.mockRestore()
})

test('waits for the phone to be unlocked, when iOS starts it before', async () => {
  Object.assign(mockOld, { files: structuredClone(today), isLocked: true })
  AppState.currentState = 'background'
  const start = await started()
  expect(start.begun()).toBe(0)
  mockOld.isLocked = false
  become('active')
  for (let turn = 0; turn < 50; turn++) await new Promise((resolve) => setTimeout(resolve, 0))
  expect(start.begun()).toBe(1)
  expect(await arrived()).toEqual(everything)
})

test('starts without what it can’t read once you’re looking at it, and deletes none of it', async () => {
  Object.assign(mockOld, { files: structuredClone(today), breaks: true })
  expect((await started()).begun()).toBe(1)
  expect(mockOld.files).not.toBeNull()
  mockOld.breaks = false
  await started()
  expect(await arrived()).toEqual(everything)
})

describe('kept text', () => {
  test('survives being stopped between the new version and the old one going', async () => {
    const kept = new KeptText('kept.json')
    kept.setItem('draft', 'Not finished')
    await kept.saved()
    expect(JSON.parse(files.get('documents/Kept/kept.json')!)).toEqual({ draft: 'Not finished' })
    // As iOS leaves it: the old one gone, the new one not yet in its place.
    await new File(Paths.document, 'kept.json').move(new File(Paths.document, 'kept.json.new'))
    expect(new KeptText('kept.json').getItem('draft')).toBe('Not finished')
  })

  test('a half-written new version doesn’t replace a whole one', async () => {
    const kept = new KeptText('half.json')
    kept.setItem('draft', 'Whole')
    await kept.saved()
    files.set('documents/Kept/half.json.new', '{"draft":"Ha')
    expect(new KeptText('half.json').getItem('draft')).toBe('Whole')
  })

  test('writes nothing over what the locked phone doesn’t give yet', async () => {
    const kept = new KeptText('locked.json')
    kept.setItem('draft', 'Not finished')
    await kept.saved()
    const locked = jest.spyOn(File.prototype, 'textSync').mockImplementation(() => {
      throw new Error('Operation not permitted')
    })
    const early = new KeptText('locked.json')
    early.setItem('count', '1')
    await early.saved()
    locked.mockRestore()
    expect(early.getItem('draft')).toBe('Not finished')
    expect(JSON.parse(files.get('documents/Kept/locked.json')!)).toEqual({ draft: 'Not finished' })
  })
})
