import type { MenuEntry } from '@/components/menu'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { openNewBot } from '../bots/NewBot'
import { icon } from '../kit/symbols'
import { openNewRoom } from '../rooms/NewRoom'

export function newEntries(gateway: GatewayModel): MenuEntry[] {
  return [
    { kind: 'item', label: 'New Bot', icon: icon('person.crop.circle.badge.plus'), onSelect: () => openNewBot(gateway) },
    { kind: 'item', label: 'New Room', icon: icon('person.2'), onSelect: () => openNewRoom(gateway) }
  ]
}
