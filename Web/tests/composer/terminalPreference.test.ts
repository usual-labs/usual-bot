// @vitest-environment jsdom
/** Who has the terminal: whoever turns it on, and those it was part of the Advanced view for. */
import { beforeEach, expect, it } from 'vitest'
import { ChatPreferences } from '@/features/settings/chatPreferences'
import { local } from '@/lib/storage'

beforeEach(() => {
  local.set('offersTerminal', null)
  local.set('advancedView', null)
})

it('is off until you turn it on', () => {
  const preferences = new ChatPreferences()
  expect(preferences.offersTerminal).toBe(false)
  preferences.set('offersTerminal', true)
  expect(preferences.offersTerminal).toBe(true)
})

it('stays for someone who had picked the Advanced view, until they turn it off', () => {
  local.set('advancedView', '1')
  const preferences = new ChatPreferences()
  expect(preferences.offersTerminal).toBe(true)
  preferences.set('offersTerminal', false)
  expect(preferences.offersTerminal).toBe(false)
})
