// @vitest-environment jsdom
/** Who has the terminal: everybody but those who turned it off. */
import { beforeEach, expect, it } from 'vitest'
import { ChatPreferences } from '@/features/settings/chatPreferences'
import { local } from '@/lib/storage'

beforeEach(() => local.set('offersTerminal', null))

it('is on until you turn it off, and stays off after a restart', () => {
  const preferences = new ChatPreferences()
  expect(preferences.offersTerminal).toBe(true)
  preferences.set('offersTerminal', false)
  expect(new ChatPreferences().offersTerminal).toBe(false)
})

it('comes back when you turn it on again', () => {
  local.set('offersTerminal', '0')
  const preferences = new ChatPreferences()
  preferences.set('offersTerminal', true)
  expect(new ChatPreferences().offersTerminal).toBe(true)
})
