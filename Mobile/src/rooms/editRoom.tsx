/** Renaming and deleting a room, in its row's menu and its details. */
import type { MenuEntry } from '@/components/menu'
import { registerRowMenu } from '@/features/sidebar/rowMenu'
import { deleteRoom, renameRoom, roomEditingUnavailable } from '@/model/rooms/roomEditing'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { ask, confirm, sayProblem } from '../kit/dialogs'
import { icon } from '../kit/symbols'
import { leaveChat } from '../navigation'

/** As long as the gateway takes. */
const longestName = 200

async function rename(gateway: GatewayModel, contact: Contact) {
  const name = (await ask({ title: 'Rename Room', message: 'It changes for everyone in the room, in every app.', action: 'Rename', value: contact.name }))?.trim()
  if (!name || name === contact.name) return
  if (Array.from(name).length > longestName) return sayProblem(`“${contact.name}” wasn’t renamed`, `Names are up to ${longestName} characters.`)
  await renameRoom(gateway, contact, name).catch((error: unknown) => sayProblem(`“${contact.name}” wasn’t renamed`, error))
}

async function remove(gateway: GatewayModel, contact: Contact) {
  if (!(await confirm({ title: `Delete “${contact.name}”?`, message: 'The room and its messages will be gone for good, and any Bot still answering stops. The Bots themselves aren’t affected.', action: 'Delete Room', destructive: true }))) return
  await deleteRoom(gateway, contact).then(
    () => leaveChat(contact.id),
    (error: unknown) => sayProblem(`“${contact.name}” wasn’t deleted`, error)
  )
}

export function roomEntries(gateway: GatewayModel, contact: Contact): MenuEntry[] {
  const reason = roomEditingUnavailable(gateway)
  const disabled = reason !== null
  return [
    { kind: 'item', label: 'Rename Room…', icon: icon('pencil'), disabled, onSelect: () => void rename(gateway, contact) },
    { kind: 'item', label: 'Delete Room…', icon: icon('trash'), destructive: true, disabled, onSelect: () => void remove(gateway, contact) },
    ...(reason ? [{ kind: 'note', label: reason } as const] : [])
  ]
}

registerRowMenu(({ gateway, contact }) => (contact.kind === 'room' ? roomEntries(gateway, contact) : []))
