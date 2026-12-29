import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { pageCommands } from '../src/commands.js'

describe('the menu’s page commands', () => {
  it('never show the same key twice', () => {
    const keys = Object.values(pageCommands).flatMap((command) => command.accelerator ?? [])
    assert.equal(new Set(keys).size, keys.length)
  })
})
