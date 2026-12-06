/**
 * Port of HermesKit/Stores/AppModel+Bots.swift's reading side and AppModel+Rooms.swift's
 * `roomEditingUnavailable`: what can be changed now, and which names are taken.
 */
import { type Contact, isMainBot, profileOf } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'

/** Why Bots (or rooms) can't be made or changed right now, in words; `null` when they can. */
export function editingUnavailable(model: GatewayModel, what: 'bots' | 'rooms'): string | null {
  if (model.isDemo) return null
  const kind = model.linkState.kind
  if (kind === 'online') return null
  if (kind === 'connecting') return 'Connecting to the gateway. Try again in a moment.'
  return what === 'bots' ? 'You’re offline. Bots can be made and changed once the gateway is back.' : 'You’re offline. Rooms can be changed once the gateway is back.'
}

/** The profile names on the gateway, hidden Bots' included, which a new Bot can't take. */
export function takenBotNames(model: GatewayModel): Set<string> {
  return new Set([...model.contacts, ...model.hiddenBots].filter((contact) => contact.kind === 'agent').map(profileOf))
}

/** `id` as it is now, following renames on the gateway (old ID to new), a loop included. */
export function currentId(renamed: Map<string, string>, id: string): string {
  const seen = new Set<string>()
  let current = id
  while (renamed.has(current) && !seen.has(current)) {
    seen.add(current)
    current = renamed.get(current)!
  }
  return current
}

/** The main profile, `default`, can't be deleted. */
export function canDeleteBot(contact: Contact): boolean {
  return contact.kind === 'agent' && !isMainBot(contact)
}
