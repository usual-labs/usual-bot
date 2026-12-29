/** A chat's or a room's part of the ⋯ on the page its name opens. */
import type { MenuEntry } from '@/components/menu'
import type { ChatThread } from '@/model/chat/ChatThread'
import { offersExport } from '@/model/chat/chatExport'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { openExport } from '../chat/ExportSheet'
import { icon } from '../kit/symbols'
import { copyLink } from '../list/menus'

export function chatEntries(gateway: GatewayModel, contact: Contact, thread: ChatThread | null): MenuEntry[] {
  return [
    ...(gateway.isDemo ? [] : [{ kind: 'item', label: 'Copy Link', icon: icon('link'), onSelect: () => void copyLink(gateway, contact.id) } as const]),
    ...(thread && offersExport(gateway, thread) ? [{ kind: 'item', label: 'Export Chat', icon: icon('square.and.arrow.up'), onSelect: () => openExport(gateway, contact, thread) } as const] : [])
  ]
}
