/** GPT-Live hands a request to Hermes with the spoken exchange around it (HermesKit/Voice/VoiceLive.swift). */
import { afterEach, expect, it, vi } from 'vitest'
import { callThreadFor } from '@/model/voice/callThread'
import type { ScriptedGateway } from './gateway'
import { openChat } from './play'

let gateway: ScriptedGateway | null = null
afterEach(() => gateway?.stop())

it('sends the request as your message, and the spoken exchange for the model alone', async () => {
  const opened = await openChat({ session_id: 'local-chat', running: false, display_messages: [], pending: [] })
  gateway = opened.gateway
  const before = gateway.sent.length
  void callThreadFor(opened.thread).delegate(' Check the backups ', 'User: Check the backups')
  await vi.waitFor(() => expect(gateway!.sent.length).toBeGreaterThan(before))
  const submit = gateway.sent.find((frame) => frame.method === 'prompt.submit')
  expect(submit?.params).toMatchObject({ text: 'Check the backups', surface: 'voice-live', voice_context: 'User: Check the backups' })
  expect(submit?.params).not.toHaveProperty('voice_turn')
})
