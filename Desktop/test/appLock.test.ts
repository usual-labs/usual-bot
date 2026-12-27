/** Port of HermesKitTests/AppLockTests.swift, and the file the setting is kept in. */
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it, mock } from 'node:test'
import { AppLock, type LockSettings, type LockStore } from '../src/mac/appLock.js'
import { LockFile } from '../src/mac/lockFile.js'

function memory(saved: LockSettings | null = null): LockStore & { saved: LockSettings | null } {
  return {
    saved,
    get mayBeOn() {
      return this.saved?.isOn ?? false
    },
    async load() {
      return this.saved
    },
    async save(settings) {
      this.saved = settings
    }
  }
}

/** A lock that was read, its clock in the test's hands, and how often it asked. */
async function made({ isOn = true, delay = 60, store }: Partial<LockSettings> & { store?: LockStore } = {}) {
  const world = { now: 1_000, answer: true, asked: 0, changes: 0 }
  const lock = new AppLock(
    store ?? memory({ isOn, delay }),
    async () => {
      world.asked += 1
      return world.answer
    },
    () => (world.changes += 1),
    () => world.now
  )
  await lock.read()
  return { lock, world }
}

/** Unlocked, then gone for `seconds`. */
async function away(lock: AppLock, world: { now: number }, seconds: number) {
  lock.wentAway()
  world.now += seconds
  await lock.cameBack()
}

describe('the app lock', () => {
  it('is off until you turn it on', async () => {
    const { lock, world } = await made({ store: memory() })
    assert.equal(lock.isOn, false)
    await away(lock, world, 7_200)
    assert.equal(lock.isLocked, false)
  })
  it('starts each launch locked while it’s on', async () => {
    assert.equal((await made()).lock.isLocked, true)
    assert.equal((await made({ isOn: false })).lock.isLocked, false)
  })
  it('locks only after the delay, and at once with none', async () => {
    const { lock, world } = await made()
    await lock.unlock()
    await away(lock, world, 59)
    assert.equal(lock.isLocked, false)
    await away(lock, world, 60)
    assert.equal(lock.isLocked, true)
    const immediate = await made({ delay: 0 })
    await immediate.lock.unlock()
    await away(immediate.lock, immediate.world, 0)
    assert.equal(immediate.lock.isLocked, true)
  })
  it('counts from the first time you left, and again after the panel', async () => {
    const { lock, world } = await made({ delay: 900 })
    await lock.unlock()
    lock.wentAway()
    world.now += 600
    lock.wentAway()
    world.now += 660
    lock.refresh()
    assert.equal(lock.isLocked, true)
    await lock.unlock()
    lock.wentAway()
    world.now += 600
    lock.restartAway()
    world.now += 660
    lock.refresh()
    assert.equal(lock.isLocked, false)
    world.now += 240
    lock.refresh()
    assert.equal(lock.isLocked, true)
  })
  it('locks by itself once the time is up', async () => {
    const { lock, world } = await made()
    await lock.unlock()
    mock.timers.enable({ apis: ['setTimeout'] })
    try {
      lock.wentAway()
      world.now += 60
      mock.timers.tick(60_000)
      assert.equal(lock.isLocked, true)
    } finally {
      mock.timers.reset()
    }
  })
  it('stays locked when you cancel, and asks by itself once', async () => {
    const { lock, world } = await made()
    world.answer = false
    await lock.askIfDue()
    await lock.askIfDue()
    assert.equal(world.asked, 1)
    assert.equal(lock.isLocked, true)
    world.answer = true
    assert.equal(await lock.unlock(), true)
    assert.equal(lock.isLocked, false)
  })
  it('opens without asking on a Mac with no password', async () => {
    const { lock, world } = await made()
    lock.setOwner({ method: 'password', canAsk: false })
    assert.equal(await lock.unlock(), true)
    assert.equal(world.asked, 0)
  })
  it('asks before it’s turned off', async () => {
    const store = memory({ isOn: true, delay: 60 })
    const { lock, world } = await made({ store })
    world.answer = false
    assert.equal(await lock.turnOff(), false)
    assert.equal(lock.isOn, true)
    world.answer = true
    assert.equal(await lock.turnOff(), true)
    assert.equal(lock.isLocked, false)
    assert.deepEqual(store.saved, { isOn: false, delay: 60 })
  })
  it('stays locked while the setting can’t be read, and reads it when you come back', async () => {
    let readable = false
    const store: LockStore = {
      mayBeOn: true,
      load: async () => {
        if (!readable) throw new Error('not yet')
        return { isOn: false, delay: 0 }
      },
      save: async () => undefined
    }
    const { lock } = await made({ store })
    assert.equal(lock.isLocked, true)
    readable = true
    await lock.cameBack()
    assert.equal(lock.isOn, false)
    assert.equal(lock.isLocked, false)
  })
})

describe('the lock’s file', () => {
  const keychain = { seal: async (text: string) => Buffer.from(text).toString('base64'), open: async (sealed: string) => Buffer.from(sealed, 'base64').toString() }
  it('is sealed while the lock is on, and only the delay while it’s off', async () => {
    const root = mkdtempSync(join(tmpdir(), 'usual-bot-lock-'))
    const path = join(root, 'lock.json')
    try {
      assert.equal(new LockFile(path, keychain).mayBeOn, false)
      await new LockFile(path, keychain).save({ isOn: true, delay: 900 })
      assert.deepEqual(Object.keys(JSON.parse(readFileSync(path, 'utf8')) as object), ['sealed'])
      assert.equal(new LockFile(path, keychain).mayBeOn, true)
      assert.deepEqual(await new LockFile(path, keychain).load(), { isOn: true, delay: 900 })
      await new LockFile(path, keychain).save({ isOn: false, delay: 900 })
      assert.equal(new LockFile(path, keychain).mayBeOn, false)
      assert.deepEqual(await new LockFile(path, keychain).load(), { isOn: false, delay: 900 })
      // Broken, it reads as locked.
      writeFileSync(path, '{')
      assert.equal(new LockFile(path, keychain).mayBeOn, true)
      await assert.rejects(new LockFile(path, keychain).load())
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
  it('isn’t written without a Keychain', async () => {
    const file = new LockFile('/nowhere/at/all.json', null)
    await file.save({ isOn: true, delay: 0 })
    assert.equal(file.mayBeOn, false)
    assert.deepEqual(await file.load(), { isOn: true, delay: 0 })
  })
})
