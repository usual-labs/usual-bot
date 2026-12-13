/** Port of VaultEditTests.swift: changing a saved item through `vault.update` (Hermes 1.0). Secret-looking values are made up. */
import { describe, expect, it } from 'vitest'
import { demoVault } from '@/demo/vault'
import { GatewayRPCError } from '@/gateway/channel'
import type { RPC } from '@/gateway/rpc'
import { isEditable, VaultEdit } from '@/model/vault/vaultEdit'
import { type IdentifierType, VaultDraft, type VaultItem } from '@/model/vault/vaultItem'
import { VaultList } from '@/model/vault/VaultList'

const saved: VaultItem = {
  id: 'vault_1',
  kind: 'login',
  label: 'Example',
  origin: 'https://example.com',
  createdAt: null,
  identifier: 'me@example.com',
  identifierType: 'email',
  hasOtp: true,
  backend: 'local'
}

const listing = { items: [{ id: 'vault_1', kind: 'login', label: 'Example', origin: 'https://example.com', identifier: 'me@example.com', identifier_type: 'email', has_otp: true, backend: 'local' }] }

/** The edit form for `saved`: as it starts, apart from what's passed. */
function loginEdit(fields: { label?: string; origin?: string; identifierType?: IdentifierType; identifier?: string; password?: string; authenticatorKey?: string } = {}) {
  return new VaultEdit(
    saved,
    VaultDraft.login({ label: 'Example', origin: 'https://example.com', identifierType: 'email', identifier: 'me@example.com', password: '', authenticatorKey: '', ...fields })
  )
}

type Answer = (params: Record<string, unknown>) => unknown

function make(answers: Record<string, Answer>, unencrypted = false) {
  const sent: Array<{ method: string; params: Record<string, unknown> }> = []
  const rpc: RPC = {
    async request<T>(method: string, params: Record<string, unknown> = {}) {
      sent.push({ method, params })
      const answer = answers[method]
      if (!answer) throw new Error(`No answer for ${method}`)
      return answer(params) as T
    }
  }
  return { list: new VaultList('scout', () => rpc, () => unencrypted), sent }
}

const refusal = (code: number, message: string) => () => {
  throw new GatewayRPCError(code, message)
}

const reloads = { 'vault.list': () => listing, 'vault.sources': () => ({ sources: [] }) }

describe('VaultEdit', () => {
  it('sends only the fields that changed', () => {
    expect(loginEdit().isComplete).toBe(false)
    expect(loginEdit({ label: 'Renamed' }).params).toEqual({ id: 'vault_1', label: 'Renamed' })
    expect(loginEdit({ origin: 'mail.example.com' }).params).toEqual({ id: 'vault_1', origin: 'https://mail.example.com' })
    expect(loginEdit({ identifierType: 'username', identifier: 'me' }).params).toEqual({ id: 'vault_1', secret: { identifier_type: 'username', identifier: 'me' } })
    expect(loginEdit({ password: 'new-test' }).params).toEqual({ id: 'vault_1', secret: { password: 'new-test' } })
  })

  it('leaves an empty password out, so Hermes keeps the saved one', () => {
    const edit = loginEdit({ label: 'Renamed', password: '', authenticatorKey: ' ' })
    expect(edit.isComplete).toBe(true)
    expect(edit.params.secret).toBeUndefined()
    expect(edit.carriesSecret).toBe(false)
    expect(loginEdit({ password: 'new-test' }).carriesSecret).toBe(true)
  })

  it('still needs a login’s name, site and username', () => {
    expect(loginEdit({ label: ' ' }).isComplete).toBe(false)
    expect(loginEdit({ label: 'Renamed', origin: '' }).isComplete).toBe(false)
    expect(loginEdit({ label: 'Renamed', identifier: '' }).isComplete).toBe(false)
  })

  it('sends only what was typed for a card', () => {
    const card: VaultItem = { ...saved, id: 'vault_2', kind: 'payment', label: 'Card', origin: null, identifier: null, identifierType: null, hasOtp: false }
    const edit = new VaultEdit(card, VaultDraft.payment({ label: 'Card', cardNumber: '', expMonth: '01', expYear: '2031', cvc: '' }))
    expect(edit.params).toEqual({ id: 'vault_2', secret: { exp_month: '01', exp_year: '2031' } })
    expect(edit.carriesSecret).toBe(true)
    expect(new VaultEdit(card, VaultDraft.payment({ label: 'Card', cardNumber: '', expMonth: '', expYear: '', cvc: '' })).isComplete).toBe(false)
  })

  it('doesn’t print its values', () => {
    const edit = loginEdit({ password: 'hunter2-test' })
    expect(String(edit)).toBe('VaultEdit(vault_1)')
    expect(JSON.stringify({ edit })).not.toContain('hunter2-test')
  })

  it('edits only the Hermes vault’s own items, of kinds the form knows', () => {
    expect(isEditable(saved)).toBe(true)
    expect(isEditable({ ...saved, backend: 'bitwarden' })).toBe(false)
    expect(isEditable({ ...saved, kind: 'note' })).toBe(false)
  })
})

describe('VaultList.update', () => {
  it('updates the profile’s item and reloads', async () => {
    const { list, sent } = make({ 'vault.update': () => ({ id: 'vault_1' }), ...reloads })
    expect(await list.update(loginEdit({ label: 'Renamed', password: 'new-test' }))).toBe(true)
    expect(sent[0]).toEqual({ method: 'vault.update', params: { profile: 'scout', id: 'vault_1', label: 'Renamed', secret: { password: 'new-test' } } })
    expect(sent.map((call) => call.method)).toEqual(['vault.update', 'vault.list', 'vault.sources'])
    expect(list.editing).toBe('available')
    expect(list.problem).toBeNull()
  })

  it('hides Edit on an older Hermes, and says so', async () => {
    const { list } = make({ 'vault.update': refusal(-32601, 'unknown method: vault.update') })
    expect(await list.update(loginEdit({ label: 'Renamed' }))).toBe(false)
    expect(list.editing).toBe('needsUpdate')
    expect(list.problem).toBe('Editing needs Hermes 1.0.')
  })

  it('keeps secrets out of a refusal', async () => {
    const { list } = make({ 'vault.update': refusal(5095, 'rejected hunter2-test') })
    expect(await list.update(loginEdit({ password: 'hunter2-test' }))).toBe(false)
    expect(list.problem).not.toContain('hunter2-test')
    expect(list.editing).toBe('unknown')
  })

  it('checks by asking with no id, and asks again until it works', async () => {
    const answers: Record<string, Answer> = { 'vault.update': refusal(-32601, 'unknown method') }
    const { list, sent } = make(answers)
    await list.checkEditing()
    expect(sent[0]?.params).toEqual({ profile: 'scout', id: '' })
    expect(list.editing).toBe('needsUpdate')
    // Hermes was updated: a later visit asks again.
    answers['vault.update'] = refusal(5095, 'id is required')
    await list.checkEditing()
    expect(list.editing).toBe('available')
    await list.checkEditing()
    expect(sent).toHaveLength(2)
  })

  it('stays unknown when the gateway couldn’t be asked', async () => {
    const { list } = make({ 'vault.update': () => Promise.reject(new Error('timed out')) })
    await list.checkEditing()
    expect(list.editing).toBe('unknown')
  })

  it('sends no new secret to an unencrypted address without your say-so', async () => {
    const { list, sent } = make({ 'vault.update': () => ({ id: 'vault_1' }), ...reloads }, true)
    expect(await list.update(loginEdit({ password: 'new-test' }))).toBe(false)
    expect(sent).toHaveLength(0)
    expect(await list.update(loginEdit({ label: 'Renamed' }))).toBe(true)
  })

  it('edits in place in the demo', async () => {
    const list = demoVault('scout', '2026-12-01T09:00:00Z')
    await list.refresh()
    await list.checkEditing()
    expect(list.editing).toBe('available')
    const item = list.items.find((entry) => entry.id === 'demo-login')!
    const edit = new VaultEdit(item, VaultDraft.login({ label: 'Renamed', origin: item.origin ?? '', identifierType: 'username', identifier: 'me', password: '' }))
    expect(await list.update(edit)).toBe(true)
    const changed = list.items.find((entry) => entry.id === 'demo-login')!
    expect(changed).toMatchObject({ label: 'Renamed', identifier: 'me', identifierType: 'username', origin: item.origin, hasOtp: true })
  })
})
