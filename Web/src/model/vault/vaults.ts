/**
 * Port of HermesKit/Stores/AppModel.swift's `vault(for:)` and `vaultLists`: each Bot's vault list,
 * made once and kept while the gateway is in use. A Bot renamed on the gateway or gone drops its
 * list, which reloads when next opened.
 */
import { type Contact, profileOf } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { isUnencrypted } from '@/model/profile/ProfileFeatures'
import { VaultList } from '@/model/vault/VaultList'

export class GatewayVaults {
  private lists = new Map<string, VaultList>()
  /** How the demo makes a Bot's list instead of asking a gateway (`src/demo/vault.ts`). */
  demo: ((profile: string) => VaultList) | null = null

  constructor(private readonly model: GatewayModel) {
    model.events.on('agentMoved', ({ from }) => this.lists.delete(from))
    model.events.on('agentForgotten', (id) => this.lists.delete(id))
  }

  /** The vault of `contact`'s profile. Call `refresh()` to load it. */
  vault(contact: Contact): VaultList {
    let list = this.lists.get(contact.id)
    if (!list) {
      const profile = profileOf(contact)
      list = this.demo?.(profile) ?? new VaultList(profile, () => this.model.onlineLink, () => isUnencrypted(this.model.summary.address))
      this.lists.set(contact.id, list)
    }
    return list
  }
}

const vaults = new WeakMap<GatewayModel, GatewayVaults>()

/** The vault lists of a gateway model. */
export function gatewayVaults(model: GatewayModel): GatewayVaults {
  let found = vaults.get(model)
  if (!found) {
    found = new GatewayVaults(model)
    vaults.set(model, found)
  }
  return found
}
