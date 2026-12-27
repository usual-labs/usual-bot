/** The choices in the chat list's menus that are the phone's own; the rest are the web's (`rowMenuEntries`). */
import * as Clipboard from 'expo-clipboard'
import { announce } from '@/components/announce'
import { type MenuEntry, separator } from '@/components/menu'
import { messageQuery, messageRefOf } from '@/features/shell/messageRef'
import { registerRowMenu } from '@/features/sidebar/rowMenu'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { snoozeEnd, snoozeLengths, snoozesOf } from '@/model/sidebar/snoozes'
import { snoozeChoice, snoozedUntilWords } from '@/model/sidebar/snoozeWording'
import type { ContactSection } from '@/model/sidebar/blocks'
import { type Contact } from '@/model/contact'
import { ask, confirm } from '../kit/dialogs'
import '../bots/editBot'
import { icon } from '../kit/symbols'
import '../rooms/editRoom'

/** A link that opens this chat, or a message in it, in Usual Bot on your phone. IDs only, never words. */
export function chatLink(gateway: GatewayModel, chat: string, item?: TranscriptItem): string | null {
  const ref = item ? messageRefOf(item) : null
  if (item && !ref) return null
  return `usualbottrial://chat/${encodeURIComponent(chat)}?gateway=${encodeURIComponent(gateway.id)}${ref ? `&${messageQuery(ref)}` : ''}`
}

export function copyLink(gateway: GatewayModel, chat: string, item?: TranscriptItem) {
  const link = chatLink(gateway, chat, item)
  if (link) void Clipboard.setStringAsync(link).then(() => announce('Link copied'))
}

registerRowMenu(({ gateway, contact }) => (gateway.isDemo ? [] : [{ kind: 'item', label: 'Copy Link', icon: icon('link'), onSelect: () => copyLink(gateway, contact.id) }]))

export function snoozeChoices(gateway: GatewayModel, contact: Contact): MenuEntry[] {
  return [
    { kind: 'note', label: 'It leaves the list until then, or until it needs you. Snoozes stay on this iPhone.' },
    ...snoozeLengths.map(
      (length): MenuEntry => ({
        kind: 'item',
        label: snoozeChoice(length),
        onSelect: () => {
          snoozesOf(gateway).snooze(contact.id, length)
          announce(`${contact.name} snoozed ${snoozedUntilWords(snoozeEnd(length, Date.now()))}`)
        }
      })
    )
  ]
}

export async function renameSection(gateway: GatewayModel, section: ContactSection) {
  const name = await ask({ title: 'Section name', action: 'Save', value: section.name })
  if (name?.trim()) gateway.sections.rename(section, name, gateway.sidebarContacts)
}

export function sectionMenu(gateway: GatewayModel, section: ContactSection): MenuEntry[] {
  const { sections } = gateway
  const list = sections.sections
  const remove = async () => {
    // A pinned chat is filed under it too, though it isn't listed there.
    const isUsed = gateway.sidebarContacts.some((contact) => contact.sectionId === section.id)
    if (!isUsed || (await confirm({ title: `Delete “${section.name}”?`, message: 'Its chats move to Other.', action: 'Delete', destructive: true }))) sections.delete(section, gateway.sidebarContacts)
  }
  return [
    { kind: 'item', label: 'Rename', icon: icon('pencil'), onSelect: () => void renameSection(gateway, section) },
    { kind: 'item', label: 'Move Up', icon: icon('arrow.up'), disabled: list[0]?.id === section.id, onSelect: () => sections.shift(section, -1) },
    { kind: 'item', label: 'Move Down', icon: icon('arrow.down'), disabled: list[list.length - 1]?.id === section.id, onSelect: () => sections.shift(section, 1) },
    separator,
    { kind: 'item', label: 'Delete', icon: icon('trash'), destructive: true, onSelect: () => void remove() }
  ]
}
