/** What a finished reply alerts as (AgentAlert.swift's `announce`). */
import { afterEach, expect, it } from 'vitest'
import { eventFrame, type ScriptedGateway } from './gateway'
import { openChat } from './play'

const gateways: ScriptedGateway[] = []
afterEach(() => gateways.splice(0).forEach((gateway) => gateway.stop()))

async function replyOf(text: string, tool?: string) {
  const { gateway, thread, heard } = await openChat({ session_id: 'local-chat', running: false, display_messages: [], pending: [] })
  gateways.push(gateway)
  thread.isVisible = false
  gateway.deliver(eventFrame('message.start'))
  if (tool) {
    gateway.deliver(eventFrame('tool.start', { tool_id: 'call-1', name: tool }))
    gateway.deliver(eventFrame('tool.complete', { tool_id: 'call-1' }))
  }
  gateway.deliver(eventFrame('message.delta', { text }))
  gateway.deliver(eventFrame('message.complete', { status: 'complete', text }))
  return heard.alerts
}

it('a reply is a message, by its first line', async () => {
  expect(await replyOf('**Done.**\n\nThe table is booked.')).toEqual([{ id: expect.any(String), kind: 'message', preview: 'Done.' }])
})

it('one that asks you to its computer needs you', async () => {
  const alerts = await replyOf('The page is open. **Please sign in**, then tell me.', 'computer_use')
  expect(alerts).toEqual([{ id: expect.any(String), kind: 'needsYou', isComputerAsk: true, preview: 'The page is open. Please sign in, then tell me.' }])
})
