/** Port of UsualUITests/PluginsWordsTests.swift: the Plugins card's statuses, and what it asks the main Bot. */
import { describe, expect, it } from 'vitest'
import { PluginRequests, PluginSummary } from '@/features/settings/pluginsWords'

const unsupported = { supported: false, installed: false, running: false }
const missing = { supported: true, installed: false, running: false }
const off = { supported: true, installed: true, running: false }
const on = { supported: true, installed: true, running: true }
type Status = typeof on | null
const computer = (...bots: Array<[string, Status]>) => PluginSummary.computer(bots.map(([name, status]) => ({ name, status })))

describe('the Plugins card', () => {
  it('names one or two Bots browsing, and counts more', () => {
    expect(PluginSummary.browser(null, [], 3)).toEqual({ kind: 'checking' })
    expect(PluginSummary.browser(false, [], 3)).toEqual({ kind: 'needsPlugin' })
    expect(PluginSummary.browser(true, [], 3)).toEqual({ kind: 'off' })
    expect(PluginSummary.browser(true, ['Juno'], 3)).toEqual({ kind: 'on', names: 'Juno' })
    expect(PluginSummary.browser(true, ['Juno', 'CMO'], 9)).toEqual({ kind: 'on', names: 'Juno, CMO' })
    expect(PluginSummary.browser(true, ['A', 'B', 'C'], 9)).toEqual({ kind: 'on', names: '3 of 9 Bots' })
    expect(PluginSummary.browser(true, ['A', 'B', 'C'], 3)).toEqual({ kind: 'on', names: 'All Bots' })
  })

  it('sums up Bot’s Computer from every Bot that answered', () => {
    expect(computer(['Ops', null], ['Forge', null])).toEqual({ kind: 'checking' })
    expect(computer(['Ops', null], ['Forge', off])).toEqual({ kind: 'ready', names: 'Forge' })
    expect(computer(['Ops', unsupported], ['Forge', unsupported])).toEqual({ kind: 'unsupported' })
    expect(computer(['Ops', missing], ['Forge', unsupported])).toEqual({ kind: 'notInstalled' })
    expect(computer(['Ops', off], ['Forge', off])).toEqual({ kind: 'ready', names: null })
    expect(computer(['Ops', off], ['Forge', missing])).toEqual({ kind: 'ready', names: 'Ops' })
    expect(computer(['Ops', on], ['Forge', off])).toEqual({ kind: 'on', names: 'Ops' })
    const four: Array<[string, Status]> = ['A', 'B', 'C', 'D'].map((name) => [name, on])
    expect(computer(...four)).toEqual({ kind: 'on', names: 'all Bots' })
    expect(computer(...four, ['E', off])).toEqual({ kind: 'on', names: '4 of 5 Bots' })
  })

  it('asks the main Bot for a goal, naming each profile, with no commands', () => {
    const message = PluginRequests.browser(
      [
        { name: 'Marloes', profile: 'marloes' },
        { name: 'Juno', profile: 'default' }
      ],
      [{ name: 'Elias', profile: 'elias' }]
    )
    expect(message).toContain('Marloes (Hermes profile `marloes`) and Juno (Hermes profile `default`)')
    expect(message).toContain('Turn browsing with my real profile off for Elias (Hermes profile `elias`)')
    expect(message).toContain('browser.use_real_profile')
    expect(message).toContain('headless')
    expect(message).toContain('Ask me first if it needs me, such as closing my browser.')
    expect(message).toContain('Tell me what you changed.')
    expect(message).toContain('sandbox that can’t reach this Hermes, stop')
    expect(message).not.toContain('hermes -p')
    expect(message).not.toContain('config set')
    expect(message).toContain('ask me to send /restart here')
  })

  it('leaves out a side of the browser request with no Bots', () => {
    const turnOn = PluginRequests.browser([{ name: 'Ops', profile: 'ops' }], [])
    expect(turnOn).toContain('Set up Usual Bot’s browser view for Ops (Hermes profile `ops`)')
    expect(turnOn).not.toContain('off for')
    const turnOff = PluginRequests.browser([], [{ name: 'Ops', profile: 'ops' }])
    expect(turnOff).not.toContain('Set up Usual Bot’s browser view')
    expect(turnOff).toContain('off for Ops (Hermes profile `ops`)')
  })

  it('names the repository and Hermes’s error when the plugin didn’t install', () => {
    const message = PluginRequests.installPlugin('plugins.manage: blocked by policy')
    expect(message).toContain('usual-labs/usual-bot')
    expect(message).toContain('Integrations/usual-bot')
    expect(message).toContain('every Bot')
    expect(message).toContain('check that it loaded')
    expect(message).toContain('Hermes’s installer said: plugins.manage: blocked by policy')
    expect(PluginRequests.installPlugin(null)).not.toContain('installer said')
    expect(message).not.toContain('git clone')
  })

  it('asks to install Bot’s Computer and check it', () => {
    expect(PluginRequests.computer).toContain('Linux desktop')
    expect(PluginRequests.computer).toContain('check')
    expect(PluginRequests.computer).toContain('sandbox')
  })
})
