/**
 * Port of VaultListTests.swift: a Bot's vault read and changed through the gateway's `vault.*`
 * calls, each naming the profile, with no secret ever reaching what the page shows. Secret-looking
 * values are made up.
 */
import { describe, expect, it } from 'vitest'
import { demoVault } from '@/demo/vault'
import { GatewayRPCError } from '@/gateway/channel'
import { errorWords } from '@/gateway/errors'
import type { RPC } from '@/gateway/rpc'
import { addedAt, isRemovable, VaultDraft } from '@/model/vault/vaultItem'
import { VaultList } from '@/model/vault/VaultList'
import { scrub } from '@/model/vault/vaultRedaction'

/** Shaped like `methods_vault.py`'s results. */
const listing = {
  items: [
    {
      id: 'vault_1',
      kind: 'login',
      label: 'Example',
      origin: 'https://example.com',
      created_at: '2026-10-30T09:15:00.123456+00:00',
      identifier: 'me@example.com',
      identifier_type: 'email',
      has_otp: true,
      backend: 'local',
      // Not in the contract: a gateway bug must not put this anywhere the page can reach it.
      password: 'stray-secret'
    },
    { id: 'vault_2', kind: 'payment', label: 'Card', origin: null, created_at: '', backend: 'local' },
    { id: 'bw:3', kind: 'login', label: 'Team', backend: 'bitwarden' }
  ]
}

const sources = {
  sources: [
    { name: 'local', display_name: 'Hermes vault', enabled: true, needs_unlock: false, unlocked: true, installed: true },
    { name: 'bitwarden', display_name: 'Bitwarden', enabled: true, needs_unlock: true, unlocked: false, installed: true }
  ]
}

const loginDraft = VaultDraft.login({ label: ' Example ', origin: 'example.com', identifierType: 'email', identifier: ' me@example.com ', password: 'hunter2-test' })

type Answer = unknown | ((params: Record<string, unknown>) => unknown)

/** A gateway answering by method; an `Error` answer is thrown. */
function scripted(answers: Record<string, Answer> = {}) {
  const sent: Array<{ method: string; params: Record<string, unknown>; timeoutMs?: number }> = []
  const rpc: RPC = {
    async request<T>(method: string, params: Record<string, unknown> = {}, timeoutMs?: number): Promise<T> {
      sent.push({ method, params, timeoutMs })
      const answer = answers[method]
      if (answer === undefined) throw new Error(`No answer for ${method}`)
      const value = typeof answer === 'function' ? (answer as (params: Record<string, unknown>) => unknown)(params) : answer
      if (value instanceof Error) throw value
      return value as T
    }
  }
  return { rpc, sent, answers }
}

function make(answers: Record<string, Answer> = {}, unencrypted = false) {
  const gateway = scripted({ 'vault.list': listing, 'vault.sources': sources, ...answers })
  return { list: new VaultList('scout', () => gateway.rpc, () => unencrypted), ...gateway }
}

const refused = (message: string, code = 5095) => new GatewayRPCError(code, message)

describe('a Bot’s vault', () => {
  it('lists metadata for the profile', async () => {
    const { list, sent } = make()
    await list.refresh()
    expect(sent.map((call) => call.params)).toEqual([{ profile: 'scout' }, { profile: 'scout' }])
    expect(list.phase).toBe('ready')
    expect(list.items.map((item) => item.id)).toEqual(['vault_1', 'vault_2', 'bw:3'])
    const login = list.items[0]
    expect(login.identifier).toBe('me@example.com')
    expect(login.hasOtp).toBe(true)
    expect(addedAt(login)).not.toBeNull()
    expect(addedAt(list.items[1])).toBeNull()
    expect(isRemovable(list.items[0]) && !isRemovable(list.items[2])).toBe(true)
    expect(list.managers.map((source) => source.displayName)).toEqual(['Bitwarden'])
    expect(JSON.stringify(list.items)).not.toContain('stray-secret')
  })

  it('says why a first load failed, and a later failure keeps the list', async () => {
    const { list, answers } = make({ 'vault.list': refused('vault file is corrupted') })
    await list.refresh()
    expect(list.phase).toBe('failed')
    expect(list.failure).toBe('vault file is corrupted')
    answers['vault.list'] = listing
    await list.refresh()
    answers['vault.list'] = refused('boom')
    await list.refresh()
    expect(list.phase).toBe('ready')
    expect(list.items).toHaveLength(3)
  })

  it('says an older gateway and no connection in words', async () => {
    const { list } = make({ 'vault.list': refused('unknown method: vault.list', -32601) })
    await list.refresh()
    expect(list.failure).toBe('This gateway’s Hermes has no credential vault. Update Hermes on it.')
    const offline = new VaultList('scout', () => null, () => false)
    await offline.refresh()
    expect(offline.phase).toBe('failed')
    expect(offline.failure).toBe(errorWords.notConnected)
  })

  it('adds a login and reloads', async () => {
    const { list, sent } = make({ 'vault.add': { id: 'vault_9' } })
    expect(await list.add(loginDraft)).toBe(true)
    expect(sent[0]).toEqual({
      method: 'vault.add',
      params: { profile: 'scout', kind: 'login', label: 'Example', origin: 'https://example.com', secret: { identifier_type: 'email', identifier: 'me@example.com', password: 'hunter2-test' } },
      timeoutMs: undefined
    })
    expect(sent.slice(1).map((call) => call.method)).toEqual(['vault.list', 'vault.sources'])
    expect(list.problem).toBeNull()
  })

  it('uses the vault’s field names for cards and addresses', () => {
    const card = VaultDraft.payment({ label: 'Card', cardNumber: '4242 4242 4242 4242', expMonth: '12', expYear: '2030', cvc: '123' })
    expect(card.isComplete).toBe(true)
    expect(card.params).toEqual({ kind: 'payment', label: 'Card', secret: { card_number: '4242424242424242', exp_month: '12', exp_year: '2030', cvc: '123' } })
    const address = VaultDraft.address({ label: 'Home', line1: '1 Example St', city: 'Testville', postalCode: '00000', country: 'Nowhere' })
    expect(address.isComplete).toBe(true)
    expect(address.params.secret).toEqual({ address_line1: '1 Example St', city: 'Testville', postal_code: '00000', country: 'Nowhere' })
    expect(VaultDraft.address({ label: 'Home', line1: '', city: '', postalCode: '', country: '' }).isComplete).toBe(false)
  })

  it('doesn’t print a draft’s values', () => {
    expect(`${loginDraft}`).toBe('VaultDraft(login)')
    expect(JSON.stringify({ draft: loginDraft })).not.toContain('hunter2-test')
  })

  it('needs a real site for a login', () => {
    const login = (origin: string) => VaultDraft.login({ label: 'L', origin, identifierType: 'username', identifier: 'me', password: 'p' })
    expect(login('https://example.com:8443').isComplete).toBe(true)
    expect(login('example.com').origin).toBe('https://example.com')
    expect(login('').isComplete).toBe(false)
    expect(login('ftp://example.com').isComplete).toBe(false)
  })

  it('keeps secrets out of a refused add', async () => {
    const { list } = make({ 'vault.add': refused('bad login me@example.com hunter2-test password=other-value') })
    expect(await list.add(loginDraft)).toBe(false)
    const problem = list.problem ?? ''
    expect(problem).not.toContain('hunter2-test')
    expect(problem).not.toContain('other-value')
    expect(problem).not.toContain('me@example.com')
  })

  it('sends nothing incomplete', async () => {
    const { list, sent } = make()
    expect(await list.add(VaultDraft.login({ label: '', origin: '', identifierType: 'email', identifier: '', password: '' }))).toBe(false)
    expect(sent).toEqual([])
  })

  it('removes only the Hermes vault’s items', async () => {
    const { list, sent, answers } = make({ 'vault.remove': { removed: true } })
    await list.refresh()
    await list.remove(list.items[2])
    expect(sent).toHaveLength(2)
    await list.remove(list.items[0])
    expect(sent[2].params).toEqual({ profile: 'scout', id: 'vault_1' })
    expect(list.items.map((item) => item.id)).toEqual(['vault_2', 'bw:3'])
    answers['vault.remove'] = { removed: false }
    await list.remove(list.items[0])
    expect(list.problem).toBe('“Card” was already gone.')
  })

  it('moves a refused switch back', async () => {
    const { list, sent } = make({ 'vault.source.set': refused('unknown vault source') })
    await list.refresh()
    const bitwarden = list.managers[0]
    const turning = list.setEnabled(false, bitwarden)
    expect(list.managers[0].enabled).toBe(false)
    await turning
    expect(sent[2].params).toEqual({ profile: 'scout', name: 'bitwarden', enabled: false })
    expect(list.managers[0].enabled).toBe(true)
    expect(list.problem).toContain('unknown vault source')
  })

  it('names the manager and profile to unlock and lock, and waits longer to unlock', async () => {
    const { list, sent } = make({ 'vault.unlock': { name: 'bitwarden', unlocked: true }, 'vault.lock': { locked: true } })
    await list.refresh()
    const bitwarden = list.managers[0]
    expect(await list.unlock(bitwarden, 'master-test')).toBe(true)
    expect(sent[2]).toEqual({ method: 'vault.unlock', params: { profile: 'scout', name: 'bitwarden', password: 'master-test' }, timeoutMs: 45_000 })
    await list.lock(bitwarden)
    expect(sent.find((call) => call.method === 'vault.lock')?.params).toEqual({ profile: 'scout', name: 'bitwarden' })
  })

  it('keeps the master password out of a failed unlock', async () => {
    const { list } = make({ 'vault.unlock': refused('bw said: wrong master-test') })
    await list.refresh()
    expect(await list.unlock(list.managers[0], 'master-test')).toBe(false)
    expect(list.problem).toBe('Couldn’t unlock Bitwarden: bw said: wrong [hidden]')
  })

  it('sends no secret over plain http without your say-so, each time', async () => {
    const { list, sent } = make({ 'vault.add': { id: 'vault_9' } }, true)
    await list.refresh()
    expect(await list.add(loginDraft)).toBe(false)
    expect(await list.unlock(list.managers[0], 'master-test')).toBe(false)
    expect(sent).toHaveLength(2)
    expect(await list.add(loginDraft, true)).toBe(true)
  })
})

describe('vault redaction', () => {
  it('takes out the secrets given, longest first, whatever their case', () => {
    expect(scrub('wrong Hunter2 and hunter2-test', ['hunter2', 'hunter2-test'])).toBe('wrong [hidden] and [hidden]')
  })

  it('takes out password-style pairs and card numbers', () => {
    expect(scrub('login failed: password=abc123 token: "x-y"')).toBe('login failed: password=[hidden] token: [hidden]')
    expect(scrub('card 4242 4242 4242 4242 declined')).toBe('card [hidden] declined')
    expect(scrub('code=123456')).toBe('code=[hidden]')
  })

  it('leaves ordinary words and short numbers alone', () => {
    expect(scrub('Bitwarden is locked. Try again in 30 seconds.')).toBe('Bitwarden is locked. Try again in 30 seconds.')
  })

  it('treats a secret with pattern characters as text', () => {
    expect(scrub('bad (a+b)* here', ['(a+b)*'])).toBe('bad [hidden] here')
  })
})

describe('the demo’s vault', () => {
  it('lists, adds and removes in memory, and a locked manager’s items go', async () => {
    const list = demoVault('forge', new Date(0).toISOString())
    await list.refresh()
    expect(list.items.map((item) => item.label)).toEqual(['Example Mail', 'Example Docs', 'Demo test card', '1 Example Street'])
    expect(await list.add(VaultDraft.address({ label: 'Office', line1: '2 Example Road', city: 'Testville', postalCode: '00000', country: 'Nowhere' }))).toBe(true)
    expect(list.items.map((item) => item.label)).toContain('Office')
    await list.remove(list.items[0])
    expect(list.items.map((item) => item.label)).not.toContain('Example Mail')
    await list.lock(list.managers[0])
    expect(list.items.map((item) => item.label)).not.toContain('Example Docs')
  })
})
