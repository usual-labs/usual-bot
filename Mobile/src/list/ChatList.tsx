import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import { Image } from 'expo-image'
import { useLayoutEffect } from 'react'
import { ActionSheetIOS, Alert, FlatList, Pressable, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { displayAddress } from '@/gateway/errors'
import { emptyListText } from '@/gateway/linkStatus'
import { type Contact, hasUnread } from '@/model/contact'
import { useActiveGateway, useApp } from '@/model/react'
import { native } from '../modules/notification-answers'
import { avatarPicture } from './avatars'
import { ConnectionNote } from './ConnectionNote'
import { Button } from './Controls'
import { phoneAccess } from './phone/access'
import { tailscale } from './phone/tailnet'
import type { Screens } from './screens'
import { type Theme, useTheme } from './theme'
import { screensFrom, useNewScreens } from './updates'
import { noteOpening } from './watch/opening'

/** The Bots of the gateway in use, in the order the web's sidebar has them. Rooms come later. */
export function ChatList({ navigation, onDemo }: NativeStackScreenProps<Screens, 'Chats'> & { onDemo: (shows: boolean) => void }) {
  const app = useApp()
  const gateway = useActiveGateway()
  const theme = useTheme()
  const insets = useSafeAreaInsets()
  const newScreens = useNewScreens()
  const isLoading = gateway !== null && !gateway.isDemo && gateway.linkState.kind === 'online' && gateway.rosterReads === 0
  const bots = (gateway?.orderedContacts ?? []).filter((contact) => contact.kind === 'agent')

  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <Pressable onPress={() => showMenu(app, onDemo, (screen) => navigation.navigate(screen))} accessibilityRole="button" accessibilityLabel="Gateway and more" hitSlop={8} style={styles.more}>
          <Text style={{ color: theme.ink, fontSize: 20, fontWeight: '700' }}>•••</Text>
        </Pressable>
      )
    })
  }, [navigation, app, onDemo, theme])

  return (
    <View style={styles.screen}>
      <FlatList
        style={{ backgroundColor: theme.pane }}
        contentInsetAdjustmentBehavior="automatic"
        data={bots}
        keyExtractor={(contact) => contact.id}
        ListEmptyComponent={gateway ? <Text style={[styles.empty, { color: theme.secondary }]}>{gateway.rosterProblem ?? (isLoading ? 'Loading your Bots…' : emptyListText(gateway.linkState))}</Text> : undefined}
        renderItem={({ item }) => (
          <Row
            contact={item}
            picture={gateway?.pictures.url(item.id) ?? null}
            theme={theme}
            onPress={() => {
              noteOpening(item.id)
              navigation.navigate('Chat', { id: item.id, name: item.name })
            }}
          />
        )}
      />
      <View style={[styles.foot, { bottom: insets.bottom + 8 }]} pointerEvents="box-none">
        {gateway && <ConnectionNote gateway={gateway} subject="your chat list" />}
        {newScreens.isReady && <Button title="New version ready. Tap to use it" prominent onPress={newScreens.use} />}
      </View>
    </View>
  )
}

/** Switching gateway, adding one, signing out, the notification test and the demo. */
function showMenu(app: ReturnType<typeof useApp>, onDemo: (shows: boolean) => void, show: (screen: 'NotificationTest' | 'Trials' | 'Tailscale' | 'PhoneAccess') => void) {
  const active = app.activeGateway
  const items: Array<{ title: string; run: () => void; removes?: boolean }> = [{ title: 'Trials', run: () => show('Trials') }]
  if (app.isDemo) items.push({ title: 'Leave the Demo', run: () => onDemo(false) })
  else {
    for (const gateway of app.signedIn) if (gateway.id !== active?.id) items.push({ title: `Switch to ${gateway.name}`, run: () => app.switchTo(gateway.id) })
    if (app.canAddGateway) items.push({ title: 'Add a Gateway', run: () => app.addGateway() })
    if (active && native) items.push({ title: 'Test a Notification', run: () => show('NotificationTest') })
    if (active && phoneAccess.isAvailable) items.push({ title: 'What Bots Can Use', run: () => show('PhoneAccess') })
    if (tailscale.isAvailable) items.push({ title: 'Tailscale', run: () => show('Tailscale') })
    items.push({ title: 'Look at the Demo', run: () => onDemo(true) })
    if (active) {
      const signOut = () =>
        Alert.alert(`Sign out of ${active.name}?`, 'Only the trial on this iPhone signs out. Your real Usual Bot stays signed in.', [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Sign Out', style: 'destructive', onPress: () => void app.signOut(active.id) }
        ])
      items.push({ title: 'Sign Out', run: signOut, removes: true })
    }
  }
  ActionSheetIOS.showActionSheetWithOptions(
    {
      title: active && !app.isDemo ? `${active.name} · ${displayAddress(active.address)}` : 'The demo',
      message: screensFrom(),
      options: [...items.map((item) => item.title), 'Cancel'],
      cancelButtonIndex: items.length,
      destructiveButtonIndex: items.flatMap((item, index) => (item.removes ? [index] : []))
    },
    (index) => items[index]?.run()
  )
}

function Row({ contact, picture, theme, onPress }: { contact: Contact; picture: string | null; theme: Theme; onPress: () => void }) {
  const status = contact.activity === 'needsYou' ? 'Needs you' : contact.activity === 'working' ? 'Working' : null
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [styles.row, pressed && { backgroundColor: theme.bubble }]}>
      <Image source={picture ?? avatarPicture(contact.id)} style={styles.avatar} />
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
  screen: { flex: 1 },
  more: { minWidth: 36, minHeight: 36, alignItems: 'center', justifyContent: 'center' },
  empty: { fontSize: 16, lineHeight: 22, textAlign: 'center', padding: 32 },
  foot: { position: 'absolute', left: 16, right: 16, gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10 },
  avatar: { width: 52, height: 52, borderRadius: 26 },
  words: { flex: 1, gap: 2 },
  name: { fontSize: 17, fontWeight: '600' },
  preview: { fontSize: 15 },
  badge: { minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center' },
  count: { color: '#ffffff', fontSize: 13, fontWeight: '600' }
})
