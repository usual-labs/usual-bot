import { useEffect, useSyncExternalStore } from 'react'
import { ownWindowKind } from '@/lib/ownWindow'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'

/** For a page in a tab that writes to `contact`'s chat: in a window of its own there's no conversation beside it that would open the chat. */
export function useOwnWindowChat(gateway: GatewayModel, contact: Contact, writes: boolean) {
  const isOnline = useSyncExternalStore(gateway.subscribe, () => gateway.linkState.isOnline)
  const isAlone = writes && ownWindowKind() === 'tab'
  const { id } = contact
  useEffect(() => {
    const bot = isAlone && isOnline ? gateway.contact(id) : null
    if (bot) gateway.openThread(bot)
  }, [gateway, id, isAlone, isOnline])
}
