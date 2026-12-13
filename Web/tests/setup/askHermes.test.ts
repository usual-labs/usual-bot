/** Port of HermesKitTests/AskHermesTests.swift: the message Ask Hermes sends the main Bot, and which Bot that is. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { demoGateways, makeDemoGateway } from '@/demo'
import { askHermes, askHermesCare, askHermesMessage, askHermesRequests, askHermesTopics } from '@/features/askHermes/askHermes'
import { hasSecretTool } from '@/features/askHermes/secretTool'
import { isLocalTerminal, terminalBackendName, terminalBackendOf } from '@/model/chat/terminalBackend'
import { bringOverProblem, mainBotState, sendToMainBot } from '@/model/mainBot'

const home = () => makeDemoGateway(demoGateways[1], Date.now(), new URLSearchParams())
const work = () => makeDemoGateway(demoGateways[0], Date.now(), new URLSearchParams())

afterEach(() => {
  while (askHermesRequests.shown) askHermesRequests.close()
  vi.useRealTimers()
})

describe('Ask Hermes', () => {
  it('ends every message with the plan, approval and keys', () => {
    const message = askHermesMessage('  Connect Telegram.\n', true)
    expect(message.startsWith('Connect Telegram.\n\n')).toBe(true)
    expect(message.endsWith(askHermesCare(true))).toBe(true)
    expect(message).toContain('request_secret')
    expect(askHermesMessage(' ', true)).toBe(askHermesCare(true))
  })

  it('never names the plugin’s tool without the plugin', () => {
    for (const topic of askHermesTopics) {
      const message = askHermesMessage(topic.request, false)
      expect(message).not.toContain('request_secret')
      expect(message).toContain('Don’t')
    }
  })

  it('has a command for every topic', () => {
    for (const topic of askHermesTopics) expect(topic.command.startsWith('hermes ')).toBe(true)
  })

  it('takes the secret tool as there until the plugin says it isn’t', () => {
    expect(hasSecretTool({ phase: 'loading', needsUpdate: false })).toBe(true)
    expect(hasSecretTool({ phase: 'ready', needsUpdate: false })).toBe(true)
    expect(hasSecretTool({ phase: 'ready', needsUpdate: true })).toBe(false)
    expect(hasSecretTool({ phase: 'notInstalled', needsUpdate: false })).toBe(false)
  })

  it('knows only a local terminal can change Hermes', () => {
    expect(terminalBackendOf({ terminal_backend: 'local' })).toBe('local')
    expect(terminalBackendOf({ terminal_backend: 'Docker' })).toBe('docker')
    expect(isLocalTerminal('docker')).toBe(false)
    expect(isLocalTerminal('managed_modal')).toBe(false)
    expect(terminalBackendName('managed_modal')).toBe('Modal')
    // Older gateways don't say.
    expect(terminalBackendOf({ model: 'x' })).toBeUndefined()
    expect(terminalBackendOf({ terminal_backend: ' ' })).toBeUndefined()
  })

  it('opens on a caller’s message, and shows the next request once one closes', () => {
    askHermes()
    expect(askHermesRequests.shown).toEqual({})
    askHermes({ message: 'Connect Telegram.', command: 'hermes gateway setup' })
    // One at a time: the second waits for the first.
    expect(askHermesRequests.shown).toEqual({})
    const serial = askHermesRequests.serial
    askHermesRequests.close()
    expect(askHermesRequests.shown).toEqual({ message: 'Connect Telegram.', command: 'hermes gateway setup' })
    expect(askHermesRequests.serial).toBe(serial + 1)
    askHermesRequests.close()
    expect(askHermesRequests.shown).toBeNull()
  })

  it('finds no main Bot at Work, and Hermes at Home', () => {
    expect(mainBotState(work()).kind).toBe('missing')
    expect(bringOverProblem(mainBotState(work()))).toBe('Your main Bot isn’t in your list yet. Check again in a moment.')
    const state = mainBotState(home())
    expect(state.kind === 'ready' && state.bot.id).toBe('default')
  })

  it('has the demo’s main Bot look first when asked to connect email', async () => {
    vi.useFakeTimers()
    const gateway = home()
    const email = askHermesTopics.find((topic) => topic.id === 'email')!
    const sending = sendToMainBot(gateway, askHermesMessage(email.request, true))
    await vi.advanceTimersByTimeAsync(1_000)
    expect((await sending).id).toBe('default')
    await vi.advanceTimersByTimeAsync(3_000)
    const thread = gateway.existingThread('default')!
    expect(JSON.stringify(thread.state.items)).toContain('hermes connectors list')
  })
})
