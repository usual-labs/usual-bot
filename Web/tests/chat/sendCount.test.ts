/** Port of SendCountTests.swift: `sends` counts each message you send once, wherever it went from. */
import { afterEach, expect, it } from 'vitest'
import { chatOn, ScriptedGateway } from './gateway'
import { openChat } from './play'

const gateways: ScriptedGateway[] = []
afterEach(() => gateways.splice(0).forEach((gateway) => gateway.stop()))
const idle = { session_id: 'local-chat', running: false, display_messages: [], pending: [] }

async function open() {
  const opened = await openChat(idle)
  gateways.push(opened.gateway)
  return opened.thread
}

it('counts a message, a queued one with nothing running, and a side question, once each', async () => {
  const thread = await open()
  thread.send('Check the backups')
  expect(thread.sends).toBe(1)
  const other = await open()
  other.enqueue('After that, the logs')
  expect(other.sends).toBe(1)
  const third = await open()
  third.send('/btw what time is it?')
  expect(third.sends).toBe(1)
  third.send('   ')
  expect(third.sends).toBe(1)
})

it('counts a message kept to send later, but not a command put back in the box', () => {
  const gateway = new ScriptedGateway()
  gateways.push(gateway)
  const { thread } = chatOn(gateway, 'scout', { link: () => null }, { lastViewed: null, unreadCount: 0 } as never)
  thread.send('Check the backups')
  expect(thread.outbox).toHaveLength(1)
  expect(thread.sends).toBe(1)
  thread.send('/model opus')
  expect(thread.sends).toBe(1)
})
