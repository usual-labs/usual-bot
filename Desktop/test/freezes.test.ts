import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { Freeze, placesIn } from '../src/watch/freezes.js'

const stack = `
    at measure (http://127.0.0.1:52011/assets/index-B1c2.js:12:3456)
    at http://127.0.0.1:52011/assets/index-B1c2.js:12:99
    at Object.run (https://example.com/private/name.js:1:2)
    at async "a secret" (http://127.0.0.1:52011/chat/Forge?words=hello:1:2)`

describe('where a frozen window was', () => {
  it('names the built file and the spot, and nothing of the address', () => {
    assert.deepEqual(placesIn(stack), ['measure index-B1c2.js:12:3456', 'unnamed index-B1c2.js:12:99', 'Object.run elsewhere:1:2', 'unnamed elsewhere:1:2'])
    assert.deepEqual(placesIn('Website owner has not opted in'), [])
  })

  it('says a place once, and how often it was in code at all', async () => {
    const said: Array<[string, Record<string, unknown>]> = []
    const freeze = new Freeze(async () => stack, (event, fields) => said.push([event, fields]), 5)
    await wait(40)
    freeze.end()
    freeze.end()
    assert.equal(said.filter(([event]) => event === 'frozen_in').length, 1)
    assert.equal(said[0]![1].at, 'measure index-B1c2.js:12:3456')
    const [, last] = said.at(-1)!
    assert.equal(said.filter(([event]) => event === 'frozen_looks').length, 1)
    assert.ok(Number(last.in_code) >= 2)
  })

  it('asks once while nothing answers, as when the page is drawing, and hears nothing after', async () => {
    let asked = 0
    let answer: (stack: string) => void = () => undefined
    const said: Array<[string, Record<string, unknown>]> = []
    const freeze = new Freeze(
      () => {
        asked += 1
        return new Promise((resolve) => (answer = resolve))
      },
      (event, fields) => said.push([event, fields]),
      5
    )
    await wait(30)
    freeze.end()
    answer(stack)
    await wait(1)
    assert.equal(asked, 1)
    assert.deepEqual(said.map(([event, { in_code }]) => [event, in_code]), [['frozen_looks', 0]])
  })
})
