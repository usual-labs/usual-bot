/** A Bot's chat or a room, by its ID. */
import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import { useCallback, useLayoutEffect, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { useActiveGateway, useRoom, useThread } from '@/model/react'
import { roomIdOf } from '@/model/rooms/room'
import { BotChat } from './chat/BotChat'
import type { Place } from './chat/place'
import { ChatButtons, ChatName } from './chat/Top'
import { RoomChat } from './rooms/RoomChat'
import type { Screens } from './screens'
import { useTheme } from './theme'

export function ChatScreen({ route, navigation }: NativeStackScreenProps<Screens, 'Chat'>) {
  const theme = useTheme()
  const { id, item, link } = route.params
  const gateway = useActiveGateway()
  const isRoom = roomIdOf(id) !== null
  const thread = useThread(isRoom ? null : id)
  const room = useRoom(isRoom ? id : null)
  const contact = gateway?.contact(id)
  // A chat you haven't opened since the app started has nothing kept of it yet.
  const isNew = !isRoom && !thread
  useLayoutEffect(() => {
    if (gateway && contact && isNew) gateway.thread(contact)
  }, [gateway, contact, isNew])
  const [place, setPlace] = useState<Place | null>(null)
  const taken = useCallback(() => navigation.setParams({ item: undefined, link: undefined }), [navigation])
  useLayoutEffect(() => {
    if (!gateway || !contact) return
    navigation.setOptions({
      headerTitle: () => <ChatName gateway={gateway} contact={contact} thread={thread} />,
      headerRight: () => <ChatButtons gateway={gateway} contact={contact} place={place} />
    })
  }, [navigation, gateway, contact, thread, place])
  if (!gateway || !contact) return <View style={[styles.page, { backgroundColor: theme.pane }]} />
  const shared = { gateway, contact, item, link, taken, onPlace: setPlace }
  if (room) return <RoomChat {...shared} room={room} />
  if (thread) return <BotChat {...shared} thread={thread} />
  return <View style={[styles.page, { backgroundColor: theme.pane }]} />
}

const styles = StyleSheet.create({ page: { flex: 1 } })
