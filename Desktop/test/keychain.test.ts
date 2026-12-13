import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { type AsyncSafeStorage, Keychain, KeychainError } from '../src/keychain.js'

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Stands in for `safeStorage`: reversible, with a switch for "no key" and a count of calls. */
function fakeStorage(options: { key?: boolean; decrypt?: (sealed: Buffer) => Promise<{ result: string }> } = {}) {
  const calls = { encrypt: 0, decrypt: 0 }
  const storage: AsyncSafeStorage = {
    encryptStringAsync: async (text) => {
      calls.encrypt += 1
      if (options.key === false) throw new Error('Error while encrypting the text provided to safeStorage.encryptStringAsync.')
      return Buffer.from(`v10${text}`)
    },
    decryptStringAsync: (sealed) => {
      calls.decrypt += 1
      if (options.decrypt) return options.decrypt(sealed)
      if (options.key === false) return Promise.reject(new Error('safeStorage.decryptStringAsync is temporarily unavailable. Please try again.'))
      return Promise.resolve({ result: sealed.toString().slice(3) })
    }
  }
  return { storage, calls }
}

describe('Keychain', () => {
  it('round-trips, and says nothing for a quick answer', async () => {
    const heard: boolean[] = []
    const keychain = new Keychain(fakeStorage().storage, (waiting) => heard.push(waiting), 20)
    assert.equal(await keychain.open(await keychain.seal('sign-ins')), 'sign-ins')
    await sleep(40)
    assert.deepEqual(heard, [])
  })

  it('says it’s waiting while macOS asks, and stops when it’s answered', async () => {
    let answer: () => void = () => undefined
    const { storage } = fakeStorage({ decrypt: (sealed) => new Promise((resolve) => (answer = () => resolve({ result: sealed.toString().slice(3) }))) })
    const heard: boolean[] = []
    const keychain = new Keychain(storage, (waiting) => heard.push(waiting), 20)
    const opening = keychain.open(Buffer.from('v10sign-ins').toString('base64'))
    assert.equal(keychain.busy, true)
    await sleep(40)
    assert.deepEqual(heard, [true])
    assert.equal(keychain.waiting, true)
    answer()
    assert.equal(await opening, 'sign-ins')
    assert.deepEqual(heard, [true, false])
    assert.equal(keychain.busy, false)
    assert.equal(keychain.waiting, false)
  })

  it('after Deny, says there’s no key, and never asks again in this launch', async () => {
    const { storage, calls } = fakeStorage({ key: false })
    const keychain = new Keychain(storage, () => undefined, 20)
    await assert.rejects(keychain.open(Buffer.from('v10sign-ins').toString('base64')), (error) => error instanceof KeychainError && error.reason === 'denied')
    const after = { ...calls }
    await assert.rejects(keychain.open('anything'), (error) => error instanceof KeychainError && error.reason === 'denied')
    await assert.rejects(keychain.seal('anything'), (error) => error instanceof KeychainError && error.reason === 'denied')
    assert.deepEqual(calls, after)
  })

  it('tells a damaged value from no key, and still seals with the key', async () => {
    const { storage } = fakeStorage({ decrypt: () => Promise.reject(new Error('Error while decrypting the ciphertext provided to safeStorage.decryptStringAsync.')) })
    const keychain = new Keychain(storage, () => undefined, 20)
    await assert.rejects(keychain.open(Buffer.from('v10garbage').toString('base64')), (error) => error instanceof KeychainError && error.reason === 'unreadable')
    assert.equal(await keychain.seal('fresh'), Buffer.from('v10fresh').toString('base64'))
  })
})
