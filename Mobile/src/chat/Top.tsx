/** A chat's or a room's top: who it's with and how the connection is, and what else it has. */
import { useNavigation } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { useMemo } from 'react'
import { ActivityIndicator, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { type MenuEntry, separator } from '@/components/menu'
import { alertMenuEntries } from '@/features/notifications/ChatAlertsControls'
import { useDelayedNote } from '@/features/shell/LinkNotes'
import { linkNote, linkNoteText } from '@/gateway/linkStatus'
import type { ChatThread } from '@/model/chat/ChatThread'
import { offersExport } from '@/model/chat/chatExport'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { alertsOf } from '@/model/notifications/alertRules'
import { useModel } from '@/model/observable'
import { calls } from '../call/current'
import { ContactAvatar } from '../kit/Avatar'
import { Menu } from '../kit/Menu'
import { icon } from '../kit/symbols'
import { copyLink } from '../list/menus'
import { HeaderButton, useBotScreens } from '../screen/ways'
import type { Screens } from '../screens'
import { Symbol } from '../Symbol'
import { useTheme } from '../theme'
import { openExport } from './ExportSheet'
import { openGoTo } from './GoTo'
import type { Place } from './place'

export function ChatName({ gateway, contact, thread }: { gateway: GatewayModel; contact: Contact; thread: ChatThread | null }) {
  const theme = useTheme()
  const { width } = useWindowDimensions()
  useModel(gateway)
  useModel(thread)
  const now = gateway.contact(contact.id) ?? contact
  const note = useDelayedNote(linkNote(gateway.linkState, thread?.isCatchingUp ?? false))
  const members = now.memberIds.flatMap((id) => gateway.contact(id) ?? [])
  return (
    // Back, and up to three buttons, have the rest.
    <View style={[styles.name, { maxWidth: width - 220 }]} accessible accessibilityRole="header" accessibilityLabel={note ? `${now.name}. ${linkNoteText[note]}` : now.name}>
      <ContactAvatar contact={now} members={members} size={30} />
      <View style={styles.words}>
        <Text numberOfLines={1} style={{ color: theme.ink, fontSize: 17, fontWeight: '600' }}>
          {now.name}
        </Text>
        {note && (
          <View style={styles.note}>
            {note !== 'noNetwork' && <ActivityIndicator size="small" style={styles.busy} />}
            <Text numberOfLines={1} style={{ color: theme.secondary, fontSize: 12 }}>
              {linkNoteText[note]}
            </Text>
          </View>
        )}
      </View>
    </View>
  )
}

export function ChatButtons({ gateway, contact, place }: { gateway: GatewayModel; contact: Contact; place: Place | null }) {
  const theme = useTheme()
  const navigation = useNavigation<NativeStackNavigationProp<Screens>>()
  useModel(gateway)
  useModel(alertsOf(gateway))
  const thread = useModel(place?.thread ?? null)
  const isOnCall = useModel(calls).current?.chat === contact.id
  const isBot = contact.kind === 'agent'
  const { id, name } = contact
  const { computer, browser } = useBotScreens(gateway, isBot ? contact : null)
  const finder = place?.finder ?? null
  const canCall = isBot && thread?.phase === 'ready'
  const alerts = alertMenuEntries(gateway, contact)
  const entries = useMemo<MenuEntry[]>(() => {
    const choice = (label: string, picture: string, onSelect: () => void): MenuEntry => ({ kind: 'item', label, icon: icon(picture), onSelect })
    return [
      ...(canCall ? [choice(isOnCall ? 'Back to the Call' : 'Voice Call', isOnCall ? 'phone.fill' : 'phone', () => navigation.navigate('Call', { id, name }))] : []),
      ...alerts,
      separator,
      ...(gateway.isDemo ? [] : [choice('Copy Link', 'link', () => copyLink(gateway, id))]),
      ...(isBot && offersExport(gateway, thread) ? [choice('Export Chat…', 'square.and.arrow.up', () => openExport(gateway, contact, thread))] : []),
      ...(finder ? [separator, choice(isBot ? 'Find in Chat' : 'Find in Room', 'magnifyingglass', () => finder.open()), choice('Go To…', 'list.bullet.indent', () => openGoTo(finder))] : [])
    ]
    // Made again with what it reads: the menu itself is iOS's, and is told when it changes.
  }, [canCall, isOnCall, navigation, id, name, alerts, gateway, isBot, thread, contact, finder])
  return (
    <View style={styles.buttons}>
      {browser && <HeaderButton symbol="globe" label={`${name}’s Browser`} isInUse={browser.isWorking} onPress={() => navigation.navigate('Browser', { id, name })} />}
      {computer && <HeaderButton symbol="display" label={`${name}’s Computer`} isInUse={computer.isWorking} onPress={() => navigation.navigate('Computer', { id, name })} />}
      <Menu entries={entries} label="More">
        <View style={styles.more}>
          <Symbol name="ellipsis" size={21} color={theme.ink} />
        </View>
      </Menu>
    </View>
  )
}

const styles = StyleSheet.create({
  name: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  words: { flexShrink: 1 },
  note: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  busy: { transform: [{ scale: 0.55 }], marginHorizontal: -3, height: 14 },
  buttons: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  more: { minWidth: 38, minHeight: 36, alignItems: 'center', justifyContent: 'center' }
})
