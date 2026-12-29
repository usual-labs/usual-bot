/** A Bot's chat or a room, by its ID. */
import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import { useCallback, useEffect, useLayoutEffect, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useActiveGateway, useRoom, useThread } from '@/model/react'
import { roomIdOf } from '@/model/rooms/room'
import { BotChat } from './chat/BotChat'
import { ChatButtons, ChatName } from './chat/Top'
import { Button } from './Controls'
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
  const taken = useCallback(() => navigation.setParams({ item: undefined, link: undefined }), [navigation])
  useLayoutEffect(() => {
    if (!gateway || !contact) return
    navigation.setOptions({
      headerTitle: () => <ChatName gateway={gateway} contact={contact} thread={thread} />,
      // Each button is a pill of its own, so iOS's one around them all goes.
      unstable_headerRightItems: () => (contact.kind === 'agent' ? [{ type: 'custom', hidesSharedBackground: true, element: <ChatButtons gateway={gateway} contact={contact} /> }] : [])
    })
  }, [navigation, gateway, contact, thread])
  if (gateway && !contact) return <Missing gateway={gateway} isRoom={isRoom} back={() => navigation.goBack()} />
  if (!gateway || !contact) return <View style={[styles.page, { backgroundColor: theme.pane }]} />
  const shared = { gateway, contact, item, link, taken }
  if (room) return <RoomChat {...shared} room={room} />
  if (thread) return <BotChat {...shared} thread={thread} />
  return <View style={[styles.page, { backgroundColor: theme.pane }]} />
}

/** A chat the gateway doesn't list: before its Bots are read, or one deleted or renamed elsewhere. */
function Missing({ gateway, isRoom, back }: { gateway: GatewayModel; isRoom: boolean; back: () => void }) {
  const theme = useTheme()
  const isKnown = gateway.isDemo || gateway.rosterReads > 0
  // One you just deleted is on its way off the screen.
  const [isHere, setHere] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setHere(true), 600)
    return () => clearTimeout(timer)
  }, [])
  if (!isHere) return <View style={[styles.page, { backgroundColor: theme.pane }]} />
  return (
    <View style={[styles.page, styles.missing, { backgroundColor: theme.pane }]}>
      {isKnown ? (
        <>
          <Text style={[styles.title, { color: theme.ink }]} accessibilityRole="header">
            {isRoom ? 'This room isn’t on this gateway anymore.' : 'This Bot isn’t on this gateway anymore.'}
          </Text>
          <Text style={[styles.words, { color: theme.secondary }]}>It may have been deleted or renamed.</Text>
          <Button title="Show Chats" onPress={back} />
        </>
      ) : (
        <Text style={[styles.words, { color: theme.secondary }]}>Opening this chat…</Text>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  missing: { alignItems: 'center', justifyContent: 'center', gap: 12, padding: 32 },
  title: { fontSize: 17, lineHeight: 22, fontWeight: '600', textAlign: 'center' },
  words: { fontSize: 15, lineHeight: 21, textAlign: 'center' }
})
