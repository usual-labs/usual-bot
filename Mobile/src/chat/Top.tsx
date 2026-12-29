/** A chat's or a room's top: who it's with and how the connection is, and for a Bot what you can watch and a call. */
import * as Haptics from 'expo-haptics'
import { useState } from 'react'
import { ActivityIndicator, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { useChatPreferences } from '@/features/settings/chatPreferences'
import { useDelayedNote } from '@/features/shell/LinkNotes'
import { nameLineFor, useSecondsSince } from '@/features/shell/NameLine'
import { useLoadedFinder } from '@/features/thread/chatFinder'
import { linkNote, linkNoteText } from '@/gateway/linkStatus'
import type { ChatThread } from '@/model/chat/ChatThread'
import { markOf, type NameLine, nameLineOptions, spokenNameLine, type StatusMark } from '@/model/chat/nameLine'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { useThread } from '@/model/react'
import { calls } from '../call/current'
import { ContactAvatar, WorkingDot } from '../kit/Avatar'
import { openProfile } from '../profile/BotProfile'
import { openRoomDetails } from '../rooms/RoomDetails'
import { HeaderButton, headerButton, PillGlass, useBotScreens } from '../screen/ways'
import { useTheme } from '../theme'

/**
 * The whole bar after Back, as its title. The buttons aren't items at the bar's end: iOS scrolls the chat to its
 * top on a tap there that isn't on a button of its own, as on the clock.
 */
export function ChatTop({ gateway, contact, thread }: { gateway: GatewayModel; contact: Contact; thread: ChatThread | null }) {
  const { width } = useWindowDimensions()
  const isBot = contact.kind === 'agent'
  // Back and the space iOS leaves after it, and the bar's margin.
  const whole = Math.max(width - (16 + 44 + 12) - 16, 0)
  return (
    // As wide as there's room for, with the name at its start: one as wide as its words was centred,
    // and moved as they changed.
    <View style={[styles.top, { width: whole }]}>
      <ChatName gateway={gateway} contact={contact} thread={thread} room={isBot ? Math.max(whole - 3 * (headerButton.size + headerButton.gap), 0) : whole} />
      {isBot && <ChatButtons gateway={gateway} contact={contact} />}
    </View>
  )
}

/** Who it's with and what's going on; it opens the profile, or the room's details, and held down opens Find. */
function ChatName({ gateway, contact, thread, room }: { gateway: GatewayModel; contact: Contact; thread: ChatThread | null; room: number }) {
  const theme = useTheme()
  const { advancedView } = useChatPreferences()
  useModel(gateway)
  useModel(thread)
  const now = gateway.contact(contact.id) ?? contact
  const note = useDelayedNote(linkNote(gateway.linkState, thread?.isCatchingUp ?? false))
  const members = now.memberIds.flatMap((id) => gateway.contact(id) ?? [])
  const line = nameLineFor({ contact: now, members: members.length, thread, note, advanced: advancedView, phone: true })
  const isBot = now.kind === 'agent'
  const seconds = useSecondsSince(line?.kind === 'reply' || line?.kind === 'background' ? line.since : null)
  const finder = useLoadedFinder(now.id)
  const find = () => {
    if (!finder) return
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
    finder.open()
  }
  const [isPressed, setPressed] = useState(false)
  // The line beside it says a Bot is working.
  const face = isBot && now.activity === 'working' ? { ...now, activity: 'idle' as const } : now
  const spoken = line && (line.kind === 'link' ? linkNoteText[line.note] : spokenNameLine(line, seconds))
  return (
    <View style={{ width: room, alignItems: 'flex-start' }}>
      <Pressable onPress={() => openDetails(gateway, now)} onLongPress={find} onPressIn={() => setPressed(true)} onPressOut={() => setPressed(false)} accessibilityRole="button" accessibilityLabel={spoken ? `${now.name}. ${spoken}` : now.name} accessibilityHint={isBot ? 'Shows routines and details' : 'Shows who’s in the room'} accessibilityActions={finder ? [{ name: 'find', label: isBot ? 'Find in Chat' : 'Find in Room' }] : []} onAccessibilityAction={({ nativeEvent }) => nativeEvent.actionName === 'find' && find()} style={styles.name}>
        <PillGlass />
        <View style={[styles.inside, isPressed && styles.pressed]}>
          <ContactAvatar contact={face} members={members} size={32} />
          <View style={styles.words}>
            {/* Between two fixed buttons, so it grows only a little. */}
            <Text numberOfLines={1} maxFontSizeMultiplier={mostLarge} style={{ color: theme.ink, fontSize: 17, fontWeight: '600' }}>
              {now.name}
            </Text>
            {line && room >= lineNeeds && (
              <View style={styles.note}>
                <Mark kind={markOf(line, now.kind)} />
                <Text numberOfLines={1} maxFontSizeMultiplier={mostLarge} style={{ color: theme.secondary, fontSize: 12, fontVariant: ['tabular-nums'] }}>
                  {line.kind === 'link' ? linkNoteText[line.note] : lineThatFits(line, seconds, room - 72)}
                </Text>
              </View>
            )}
          </View>
        </View>
      </Pressable>
    </View>
  )
}

/** Under this there's only room for the name. */
const lineNeeds = 90
const mostLarge = 1.12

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

const openDetails = (gateway: GatewayModel, contact: Contact) => (contact.kind === 'agent' ? openProfile(gateway, contact.id) : openRoomDetails(gateway, contact.id))

/** A Bot's computer, its browser and a call. A room has none, and all else about a chat is on its page. */
function ChatButtons({ gateway, contact }: { gateway: GatewayModel; contact: Contact }) {
  const theme = useTheme()
  const thread = useThread(contact.id)
  const isOnCall = useModel(calls).isWith(gateway.id, contact.id)
  const screens = useBotScreens(gateway, contact)
  if (!screens) return null
  const { id, name } = contact
  return (
    <View style={styles.buttons}>
      <HeaderButton symbol="display" label={`${name}’s Computer`} isInUse={screens.computer.isWorking} onPress={screens.computer.press} />
      <HeaderButton symbol="globe" label={`${name}’s Browser`} isInUse={screens.browser.isWorking} onPress={screens.browser.press} />
      {isOnCall ? <HeaderButton symbol="phone.down.fill" label="End Call" tone={theme.danger} onPress={() => calls.hangUp()} /> : <HeaderButton symbol="waveform" label="Voice Call" disabled={thread?.phase !== 'ready'} onPress={() => calls.start(gateway, id)} />}
    </View>
  )
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  name: { maxWidth: '100%', height: 44, justifyContent: 'center' },
  inside: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 6, paddingRight: 16 },
  pressed: { opacity: 0.6 },
  words: { flexShrink: 1 },
  note: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  mark: { width: 10, height: 14, alignItems: 'center', justifyContent: 'center' },
  busy: { transform: [{ scale: 0.5 }] },
  dot: { width: 6, height: 6, borderRadius: 3 },
  buttons: { flexDirection: 'row', alignItems: 'center', gap: headerButton.gap }
})
