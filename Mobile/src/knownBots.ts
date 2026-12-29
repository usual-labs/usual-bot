/** Tells the share sheet and Siri which Bots and rooms there are, as the app last knew them. */
import type { AppModel } from '@/model/AppModel'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { displayAddress } from '@/gateway/errors'
import { watch } from '@/model/watch/watch'
import { native, type KnownBot } from '../modules/share-box'
import { local } from '@/lib/storage'

const key = 'knownBots'

export function shareKnownBots(app: AppModel) {
  if (!native) return
  let stop: (() => void) | null = null
  let timer: ReturnType<typeof setTimeout> | null = null
  const follow = (gateway: GatewayModel | null) => {
    stop?.()
    if (timer) clearTimeout(timer)
    timer = null
    const later = () => {
      timer ??= setTimeout(() => {
        timer = null
        void tell(app, gateway)
      }, 2_000)
    }
    later()
    stop = gateway?.subscribe(later) ?? null
  }
  follow(app.active)
  app.events.on('activeChanged', follow)
}

async function tell(app: AppModel, gateway: GatewayModel | null) {
  const known = local.getJSON<Record<string, KnownBot[]>>(key, {})
  // None yet is a gateway still being read, not one without Bots.
  if (gateway && gateway.contacts.length > 0) known[gateway.id] = gateway.orderedContacts.map(({ id, name, kind }) => ({ gateway: gateway.id, gatewayName: gateway.summary.name || displayAddress(gateway.summary.address), id, name, isRoom: kind === 'room' }))
  // A gateway you left takes its Bots with it.
  const here = new Set(app.gateways.map(({ id }) => id))
  for (const id of Object.keys(known)) if (!here.has(id)) delete known[id]
  local.setJSON(key, known)
  const changed = await native!.keepBots(Object.values(known).flat())
  if (changed) watch('bots.shared', { bots: Object.values(known).flat().length })
}
