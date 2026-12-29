/** What a request about the plugin names. */
import { expect, it } from 'vitest'
import { botList } from '@/features/settings/pluginsWords'

it('names each Bot with the Hermes profile it runs as', () => {
  const [marloes, juno, ops] = [
    { name: 'Marloes', profile: 'marloes' },
    { name: 'Juno', profile: 'default' },
    { name: 'Ops', profile: 'ops' }
  ]
  expect(botList([])).toBe('')
  expect(botList([ops!])).toBe('Ops (Hermes profile `ops`)')
  expect(botList([marloes!, juno!, ops!])).toBe('Marloes (Hermes profile `marloes`), Juno (Hermes profile `default`) and Ops (Hermes profile `ops`)')
})
