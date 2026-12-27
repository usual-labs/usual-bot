/** What can be done to a Bot as a whole, in its row's menu and its profile's. */
import { useState } from 'react'
import type { MenuEntry } from '@/components/menu'
import { separator } from '@/components/menu'
import { registerRowMenu } from '@/features/sidebar/rowMenu'
import { describeError } from '@/gateway/errors'
import { conjunction } from '../kit/words'
import { activityNote, deleteBot, hideBot, longestBotName, removeBotPicture, renameBot, sameName, setBotPicture } from '@/model/bots/editing'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { watch } from '@/model/watch/watch'
import { ask, sayProblem } from '../kit/dialogs'
import { Form } from '../kit/Form'
import { openSheet } from '../kit/pages'
import { Foot, Group, TextRow } from '../kit/rows'
import { icon } from '../kit/symbols'
import { leaveChat } from '../navigation'
import { pictureEntries } from './picture'

async function rename(gateway: GatewayModel, contact: Contact) {
  const name = (await ask({ title: 'Rename Bot', message: 'Only the name changes. Its chats, routines and settings stay as they are.', action: 'Rename', value: contact.name }))?.trim()
  if (!name || name === contact.name) return
  if (name.length > longestBotName) return sayProblem(`“${contact.name}” wasn’t renamed`, `Names are up to ${longestBotName} characters.`)
  await renameBot(gateway, contact, name).catch((error: unknown) => sayProblem(`“${contact.name}” wasn’t renamed`, error))
}

export function botEntries(gateway: GatewayModel, contact: Contact, { hides = true }: { hides?: boolean } = {}): MenuEntry[] {
  const reason = gateway.botEditingUnavailable
  const disabled = reason !== null
  const entries: MenuEntry[] = [
    { kind: 'item', label: 'Rename…', icon: icon('pencil'), disabled, onSelect: () => void rename(gateway, contact) },
    {
      kind: 'sub',
      label: 'Change Picture',
      icon: icon('camera'),
      disabled,
      entries: pictureEntries((picture) => void setBotPicture(gateway, contact, picture).catch((error: unknown) => sayProblem(`${contact.name}’s picture didn’t change`, error)))
    }
  ]
  if (contact.picture) entries.push({ kind: 'item', label: 'Remove Picture', icon: icon('person.crop.circle'), disabled, onSelect: () => void removeBotPicture(gateway, contact).catch((error: unknown) => sayProblem(`${contact.name}’s picture is still there`, error)) })
  if (hides) {
    const hide = () =>
      hideBot(gateway, contact).then(
        () => leaveChat(contact.id),
        (error: unknown) => sayProblem(`${contact.name} wasn’t hidden`, error)
      )
    entries.push({ kind: 'item', label: 'Hide Bot', icon: icon('eye.slash'), disabled, onSelect: () => void hide() })
  }
  if (gateway.canDeleteBot(contact)) {
    entries.push(separator, { kind: 'item', label: 'Delete Bot…', icon: icon('trash'), destructive: true, disabled, onSelect: () => openSheet({ title: `Delete “${contact.name}”?`, name: 'delete_bot', render: (close) => <DeleteBot gateway={gateway} contact={contact} close={close} /> }) })
  }
  if (reason) entries.push({ kind: 'note', label: reason })
  return entries
}

// The row's menu has Hide Bot and the reason already.
registerRowMenu(({ gateway, contact }) => (contact.kind === 'agent' ? botEntries(gateway, contact, { hides: false }).filter((entry) => entry.kind !== 'note') : []))

/** Deleting one loses its whole Hermes profile, so it asks you to type its name first. */
function DeleteBot({ gateway, contact: first, close }: { gateway: GatewayModel; contact: Contact; close: () => void }) {
  const contact = gateway.contact(first.id) ?? first
  const [typed, setTyped] = useState('')
  const [isBusy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const rooms = gateway.roomsIncluding(contact)
  const note = activityNote(contact)
  const run = async () => {
    setBusy(true)
    setProblem(null)
    try {
      await deleteBot(gateway, contact)
      watch('bot.deleted')
      close()
      leaveChat(contact.id)
    } catch (error) {
      setProblem(`${contact.name} wasn’t deleted. ${describeError(error)}`)
      setBusy(false)
    }
  }
  return (
    <Form action={{ title: 'Delete', isEnabled: sameName(typed, contact.name), run: () => void run() }} isBusy={isBusy} problem={problem}>
      <Foot>
        {`This deletes ${contact.name}’s Hermes profile from the gateway, with everything in it: its chats, routines, skills, memory, vault, keys and apps. It goes from every app, and it can’t be undone.`}
        {note ? `\n\n${note}` : ''}
        {rooms.length > 0 ? `\n\nIt stays listed in ${conjunction(rooms.map((room) => room.name))}, but can’t answer there any more. Delete a room to be rid of it.` : ''}
      </Foot>
      <Group title={`Type ${contact.name} to confirm`}>
        <TextRow label={`Type the Bot’s name, ${contact.name}, to confirm`} isHidden value={typed} onChangeText={setTyped} placeholder={contact.name} autoFocus spellCheck={false} />
      </Group>
    </Form>
  )
}
