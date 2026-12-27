/** Port of ThreadRestartTests in PluginRestartTests.swift: `/restart` typed in a chat's message box. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { HermesRestarter, RestartOutcome } from '@/model/chat/threadRestart'
import { chatOn, ScriptedGateway, until } from './gateway'
import { readyFrame } from './play'

const gateways: ScriptedGateway[] = []
afterEach(() => {
  gateways.splice(0).forEach((gateway) => gateway.stop())
  vi.useRealTimers()
})

async function chat(running: number | null, outcome: RestartOutcome = { kind: 'restarted' }, isRestarting = false) {
  const gateway = new ScriptedGateway()
  gateways.push(gateway)
  await gateway.connect(readyFrame)
  const restart = vi.fn(async () => outcome)
  const restarter: HermesRestarter = { runningWork: async () => running, restart, isRestarting: () => isRestarting }
  const { thread } = chatOn(gateway, 'scout', { restarter: () => restarter })
  thread.open('local-chat')
  await gateway.answer(0, 'session.resume', { session_id: 'local-chat', running: false, display_messages: [], pending: [] })
  await until(() => thread.isAttached, 'the chat to attach')
  const notices = () => thread.state.items.flatMap((item) => (item.content.kind === 'notice' ? [item.content.text] : []))
  return { thread, gateway, restart, notices }
}

describe('/restart in the message box', () => {
  it('restarts Hermes at once with nothing running, and sends the Bot nothing', async () => {
    const { thread, gateway, restart, notices } = await chat(0)
    const sent = gateway.sent.length
    thread.sendFromBox(' /restart ')
    await until(() => notices().includes('Hermes restarted.'), 'the restart')
    expect(restart).toHaveBeenCalledOnce()
    expect(notices()).toEqual(['You asked Hermes to restart.', 'Restarting Hermes. Your chats reconnect when it’s back.', 'Hermes restarted.'])
    expect(gateway.sent).toHaveLength(sent)
    expect(thread.sends).toBe(1)
  })

  it('warns while replies run, and restarts when asked again', async () => {
    const { thread, restart, notices } = await chat(2)
    thread.sendFromBox('/restart')
    await until(() => notices().length === 2, 'the warning')
    expect(notices()[1]).toBe('2 replies still running, which a restart stops. Send /restart again to restart anyway.')
    expect(restart).not.toHaveBeenCalled()
    thread.sendFromBox('/restart')
    await until(() => restart.mock.calls.length === 1, 'the restart')
  })

  it('warns again after another message went in between', async () => {
    const { thread, restart, notices } = await chat(1)
    thread.sendFromBox('/restart')
    await until(() => notices().length === 2, 'the warning')
    expect(notices()[1]).toContain('1 reply still running')
    thread.sendFromBox('Hello')
    thread.sendFromBox('/restart')
    await until(() => notices().filter((text) => text.includes('still running')).length === 2, 'the second warning')
    expect(restart).not.toHaveBeenCalled()
  })

  it('says how it went', async () => {
    const cant = await chat(0, { kind: 'cantFromHere' })
    cant.thread.sendFromBox('/restart')
    await until(() => cant.notices().at(-1) === 'Usual Bot can’t restart this Hermes. Restart it where it runs.', 'the refusal')
    const busy = await chat(0, { kind: 'restarted' }, true)
    busy.thread.sendFromBox('/restart')
    await until(() => busy.notices().at(-1) === 'Already restarting.', 'the notice')
    expect(busy.restart).not.toHaveBeenCalled()
  })

  it('sends anything else as words, and `send` never restarts', async () => {
    const { thread, restart } = await chat(0)
    thread.sendFromBox('/restart the server')
    thread.send('/restart')
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(restart).not.toHaveBeenCalled()
  })
})
