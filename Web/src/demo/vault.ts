/**
 * Port of Demo.swift's `vaultItems` and `vaultSources`: made-up logins, a card and an address for
 * each Work Bot, with Bitwarden on and 1Password not installed. There is no secret behind any of
 * them. Unlike the Mac's sample lists, the demo's take changes in memory, so adding, editing,
 * removing, locking and switching a manager all show; nothing reaches a gateway.
 */
import { registerDemo } from '@/demo/registry'
import type { RPC } from '@/gateway/rpc'
import { VaultList } from '@/model/vault/VaultList'
import { gatewayVaults } from '@/model/vault/vaults'

interface Row {
  id: string
  kind: string
  label: string
  origin?: string
  created_at: string
  identifier?: string
  identifier_type?: string
  has_otp?: boolean
  backend: string
}

function demoItems(added: string): Row[] {
  return [
    {
      id: 'demo-login',
      kind: 'login',
      label: 'Example Mail',
      origin: 'https://mail.example.com',
      created_at: added,
      identifier: 'demo-user@example.com',
      identifier_type: 'email',
      has_otp: true,
      backend: 'local'
    },
    {
      id: 'demo-team',
      kind: 'login',
      label: 'Example Docs',
      origin: 'https://docs.example.com',
      created_at: added,
      identifier: 'demo-user',
      identifier_type: 'username',
      backend: 'bitwarden'
    },
    { id: 'demo-card', kind: 'payment', label: 'Demo test card', created_at: added, backend: 'local' },
    { id: 'demo-address', kind: 'address', label: '1 Example Street', created_at: added, backend: 'local' }
  ]
}

const demoSources = () => [
  { name: 'local', display_name: 'Hermes vault', enabled: true, needs_unlock: false, unlocked: true, installed: true },
  { name: 'bitwarden', display_name: 'Bitwarden', enabled: true, needs_unlock: true, unlocked: true, installed: true },
  { name: 'onepassword', display_name: '1Password', enabled: true, needs_unlock: true, unlocked: false, installed: false }
]

/** A vault that answers the vault calls from memory, for one Bot. */
export function demoVault(profile: string, added: string, filled = true): VaultList {
  let items = filled ? demoItems(added) : []
  const sources = filled ? demoSources() : [demoSources()[0]]
  let next = 1
  const rpc: RPC = {
    async request<T>(method: string, params: Record<string, unknown> = {}): Promise<T> {
      await new Promise((resolve) => setTimeout(resolve, 150))
      const source = sources.find((item) => item.name === params.name)
      const answer = (): unknown => {
        switch (method) {
          case 'vault.list':
            // A locked manager contributes nothing, as on a gateway.
            return { items: items.filter((item) => sources.some((each) => each.name === item.backend && each.enabled && each.unlocked)) }
          case 'vault.sources':
            return { sources: sources.map((item) => ({ ...item })) }
          case 'vault.add': {
            const secret = (params.secret ?? {}) as Record<string, string>
            items = [
              ...items,
              {
                id: `demo-added-${next++}`,
                kind: String(params.kind),
                label: String(params.label),
                origin: typeof params.origin === 'string' ? params.origin : undefined,
                created_at: new Date().toISOString(),
                identifier: secret.identifier,
                identifier_type: secret.identifier_type,
                has_otp: Boolean(secret.otp_secret),
                backend: 'local'
              }
            ]
            return { ok: true }
          }
          case 'vault.update': {
            // As Hermes 1.0: no id is refused before the vault opens, which is how Edit is found.
            const item = items.find((entry) => entry.id === params.id)
            if (!params.id || !item) throw Object.assign(new Error(params.id ? 'No such item.' : 'id is required'), { code: 5095 })
            const secret = (params.secret ?? {}) as Record<string, string>
            Object.assign(item, {
              label: typeof params.label === 'string' ? params.label : item.label,
              origin: typeof params.origin === 'string' ? params.origin : item.origin,
              identifier: secret.identifier ?? item.identifier,
              identifier_type: secret.identifier_type ?? item.identifier_type,
              has_otp: secret.otp_secret ? true : item.has_otp
            })
            return { id: item.id }
          }
          case 'vault.remove': {
            const before = items.length
            items = items.filter((item) => item.id !== params.id)
            return { removed: items.length < before }
          }
          case 'vault.source.set':
            if (source) Object.assign(source, { enabled: params.enabled === true, unlocked: params.enabled === true && source.unlocked })
            return { ok: true }
          case 'vault.unlock':
            if (source) source.unlocked = true
            return { ok: true }
          case 'vault.lock':
            if (source) source.unlocked = false
            return { ok: true }
          default:
            throw new Error(`The demo has no “${method}”.`)
        }
      }
      return answer() as T
    }
  }
  return new VaultList(profile, () => rpc, () => false)
}

registerDemo((model, { scene, ago }) => {
  const added = new Date(ago(9 * 24 * 60)).toISOString()
  // Home's Bots start with an empty vault, as the Mac's do.
  gatewayVaults(model).demo = (profile) => demoVault(profile, added, scene === 'work')
})
