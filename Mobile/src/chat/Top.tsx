/** A chat's or a room's top: who it's with and how the connection is, and what else it has. */
import { useNavigation } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { useMemo } from 'react'
import { ActivityIndicator, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { type MenuEntry, separator } from '@/components/menu'
import { alertMenuEntries } from '@/features/notifications/ChatAlertsControls'
import { useChatPreferences } from '@/features/settings/chatPreferences'
import { useDelayedNote } from '@/features/shell/LinkNotes'
import { nameLineFor, useSecondsSince } from '@/features/shell/NameLine'
import { linkNote, linkNoteText } from '@/gateway/linkStatus'
import type { ChatThread } from '@/model/chat/ChatThread'
import { offersExport } from '@/model/chat/chatExport'
import { markOf, type NameLine, nameLineOptions, spokenNameLine, type StatusMark } from '@/model/chat/nameLine'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { alertsOf } from '@/model/notifications/alertRules'
import { useModel } from '@/model/observable'
import { calls } from '../call/current'
import { ContactAvatar, WorkingDot } from '../kit/Avatar'
import { Menu } from '../kit/Menu'
import { icon } from '../kit/symbols'
import { copyLink } from '../list/menus'
import { openAllowed } from '../profile/AllowedPage'
import { openProfile } from '../profile/BotProfile'
import { openRoomDetails } from '../rooms/RoomDetails'
import { HeaderButton, useBotScreens } from '../screen/ways'
import type { Screens } from '../screens'
import { Symbol } from '../Symbol'
import { useTheme } from '../theme'
import { openExport } from './ExportSheet'
import { openGoTo } from './GoTo'
import type { Place } from './place'

/** Who it's with and what's going on; it opens the profile, or the room's details. */
export function ChatName({ gateway, contact, thread }: { gateway: GatewayModel; contact: Contact; thread: ChatThread | null }) {
  const theme = useTheme()
  const { width } = useWindowDimensions()
  const { advancedView } = useChatPreferences()
  useModel(gateway)
  useModel(thread)
  const now = gateway.contact(contact.id) ?? contact
  const note = useDelayedNote(linkNote(gateway.linkState, thread?.isCatchingUp ?? false))
  const members = now.memberIds.flatMap((id) => gateway.contact(id) ?? [])
  const line = nameLineFor({ contact: now, members: members.length, thread, note, advanced: advancedView, phone: true })
  const isBot = now.kind === 'agent'
  const seconds = useSecondsSince(line?.kind === 'reply' || line?.kind === 'background' ? line.since : null)
  // Back, and up to three buttons, have the rest.
  const room = width - 220
  // The line beside it says a Bot is working.
  const face = isBot && now.activity === 'working' ? { ...now, activity: 'idle' as const } : now
  const spoken = line && (line.kind === 'link' ? linkNoteText[line.note] : spokenNameLine(line, seconds))
  return (
    <Pressable onPress={() => openDetails(gateway, now)} accessibilityRole="button" accessibilityLabel={spoken ? `${now.name}. ${spoken}` : now.name} accessibilityHint={isBot ? 'Shows routines and details' : 'Shows who’s in the room'} style={({ pressed }) => [styles.name, { maxWidth: room, opacity: pressed ? 0.6 : 1 }]}>
      <ContactAvatar contact={face} members={members} size={30} />
      <View style={styles.words}>
        <Text numberOfLines={1} style={{ color: theme.ink, fontSize: 17, fontWeight: '600' }}>
          {now.name}
        </Text>
        {line && (
          <View style={styles.note}>
            <Mark kind={markOf(line, now.kind)} />
            <Text numberOfLines={1} style={{ color: theme.secondary, fontSize: 12, fontVariant: ['tabular-nums'] }}>
              {line.kind === 'link' ? linkNoteText[line.note] : lineThatFits(line, seconds, room - 53)}
            </Text>
          </View>
        )}
      </View>
    </Pressable>
  )
}

/** About how wide a character of the line is, for choosing words that fit whole. */
const characterWidth = 6.4
const lineThatFits = (line: NameLine, seconds: number | null, room: number) => {
  const options = nameLineOptions(line, seconds, true)
  return options.find((words) => words.length * characterWidth <= room) ?? options.at(-1)
}

/** One slot, so the words start at the same place whatever is going on. */
function Mark({ kind }: { kind: StatusMark }) {
  const theme = useTheme()
  if (kind === 'none') return null
  return <View style={styles.mark}>{kind === 'spinner' ? <ActivityIndicator size="small" style={styles.busy} /> : kind === 'pulse' ? <WorkingDot plain size={6} /> : <View style={[styles.dot, { backgroundColor: theme.online }]} />}</View>
}

export const openDetails = (gateway: GatewayModel, contact: Contact) => (contact.kind === 'agent' ? openProfile(gateway, contact.id) : openRoomDetails(gateway, contact.id))

export function ChatButtons({ gateway, contact, place }: { gateway: GatewayModel; contact: Contact; place: Place | null }) {
  const theme = useTheme()
  const navigation = useNavigation<NativeStackNavigationProp<Screens>>()
  useModel(gateway)
  useModel(alertsOf(gateway))
  const thread = useModel(place?.thread ?? null)
  const isOnCall = useModel(calls).isWith(gateway.id, contact.id)
  const isBot = contact.kind === 'agent'
  const { id, name } = contact
  const { computer, browser } = useBotScreens(gateway, isBot ? contact : null)
  const finder = place?.finder ?? null
  const canCall = isBot && thread?.phase === 'ready'
  const alerts = alertMenuEntries(gateway, contact)
  const entries = useMemo<MenuEntry[]>(() => {
    const choice = (label: string, picture: string, onSelect: () => void): MenuEntry => ({ kind: 'item', label, icon: icon(picture), onSelect })
    return [
      choice(isBot ? 'View Profile' : 'Room Details', isBot ? 'person.crop.circle' : 'person.2', () => openDetails(gateway, contact)),
      ...(canCall ? [choice(isOnCall ? 'End Call' : 'Voice Call', isOnCall ? 'phone.down' : 'phone', () => (isOnCall ? calls.hangUp() : calls.start(gateway, id)))] : []),
      ...alerts,
      ...(thread ? [choice('What You’ve Allowed', 'checkmark.shield', () => openAllowed(gateway, id))] : []),
      separator,
      ...(gateway.isDemo ? [] : [choice('Copy Link', 'link', () => void copyLink(gateway, id))]),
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
  note: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  mark: { width: 10, height: 14, alignItems: 'center', justifyContent: 'center' },
  busy: { transform: [{ scale: 0.5 }] },
  dot: { width: 6, height: 6, borderRadius: 3 },
  buttons: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  more: { minWidth: 38, minHeight: 36, alignItems: 'center', justifyContent: 'center' }
})
