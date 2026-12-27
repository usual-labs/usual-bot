import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import { Image } from 'expo-image'
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native'
import { type Contact, hasUnread } from '@/model/contact'
import { useActiveGateway } from '@/model/react'
import { avatarPicture } from './avatars'
import type { Screens } from './screens'
import { type Theme, useTheme } from './theme'

/** The Bots of the gateway in use, in the order the web's sidebar has them. Rooms come later. */
export function ChatList({ navigation }: NativeStackScreenProps<Screens, 'Chats'>) {
  const gateway = useActiveGateway()
  const theme = useTheme()
  const bots = (gateway?.orderedContacts ?? []).filter((contact) => contact.kind === 'agent')
  return (
    <FlatList
      style={{ backgroundColor: theme.pane }}
      contentInsetAdjustmentBehavior="automatic"
      data={bots}
      keyExtractor={(contact) => contact.id}
      renderItem={({ item }) => <Row contact={item} theme={theme} onPress={() => navigation.navigate('Chat', { id: item.id, name: item.name })} />}
    />
  )
}

function Row({ contact, theme, onPress }: { contact: Contact; theme: Theme; onPress: () => void }) {
  const status = contact.activity === 'needsYou' ? 'Needs you' : contact.activity === 'working' ? 'Working' : null
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [styles.row, pressed && { backgroundColor: theme.bubble }]}>
      <Image source={avatarPicture(contact.id)} style={styles.avatar} />
      <View style={styles.words}>
        <Text style={[styles.name, { color: theme.ink }]} numberOfLines={1}>
          {contact.name}
        </Text>
        <Text style={[styles.preview, { color: contact.activity === 'needsYou' ? theme.needsYouInk : theme.secondary }]} numberOfLines={1}>
          {status ?? contact.preview ?? ''}
        </Text>
      </View>
      {hasUnread(contact) && (
        <View style={[styles.badge, { backgroundColor: theme.accent }]}>
          <Text style={styles.count}>{contact.unreadCount > 0 ? contact.unreadCount : ' '}</Text>
        </View>
      )}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10 },
  avatar: { width: 52, height: 52, borderRadius: 26 },
  words: { flex: 1, gap: 2 },
  name: { fontSize: 17, fontWeight: '600' },
  preview: { fontSize: 15 },
  badge: { minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center' },
  count: { color: '#ffffff', fontSize: 13, fontWeight: '600' }
})
