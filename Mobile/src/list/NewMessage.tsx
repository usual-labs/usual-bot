/** Who to write to, from the app icon's New Message or a link: the list's Bots and rooms, in its order. */
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { rosterOrder } from '@/model/contact'
import { ContactAvatar } from '../kit/Avatar'
import { openSheet } from '../kit/pages'
import { Group, Note, PageScroll, Row } from '../kit/rows'
import { openChat } from '../navigation'

export function openNewMessage(gateway: GatewayModel) {
  openSheet({ title: 'New Message', name: 'new_message', render: (close) => <NewMessage gateway={gateway} close={close} /> })
}

function NewMessage({ gateway, close }: { gateway: GatewayModel; close: () => void }) {
  useModel(gateway)
  const chats = [...gateway.sidebarContacts].sort(rosterOrder)
  return (
    <PageScroll>
      <Group footer="Choose a Bot or room.">
        {chats.length === 0 && <Note>No Bots yet. Make one with New Bot.</Note>}
        {chats.map((contact) => (
          <Row
            key={contact.id}
            label={contact.name}
            detail={contact.kind === 'room' ? 'Room' : undefined}
            leading={<ContactAvatar contact={contact} members={contact.memberIds.flatMap((id) => gateway.contact(id) ?? [])} size={34} />}
            hint="Opens the chat"
            onPress={() => {
              close()
              openChat(contact.id, contact.name)
            }}
          />
        ))}
      </Group>
    </PageScroll>
  )
}
