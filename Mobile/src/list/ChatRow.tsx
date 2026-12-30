import { type ReactNode, useRef } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import Swipeable, { type SwipeableMethods, SwipeDirection } from 'react-native-gesture-handler/ReanimatedSwipeable'
import Animated, { type SharedValue, useAnimatedStyle, useReducedMotion } from 'react-native-reanimated'
import { announce } from '@/components/announce'
import { previewText, rowSpeech, stamp } from '@/features/sidebar/speech'
import { type Contact, hasUnread } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { alertsOf } from '@/model/notifications/alertRules'
import { alertsSummary } from '@/model/notifications/chatAlerts'
import { useModel } from '@/model/observable'
import { contactRole } from '@/model/sidebar/botRole'
import { snoozesOf } from '@/model/sidebar/snoozes'
import { markRoomRead } from '@/model/sidebar/unread'
import { watch } from '@/model/watch/watch'
import { ContactAvatar, UnreadBadge } from '../kit/Avatar'
import { heldForMenu, Menu, type MenuEntry, showSheet } from '../kit/Menu'
import { Symbol } from '../Symbol'
import { useTheme } from '../theme'
import { snoozeChoices } from './menus'

export const rowHeight = 73
const actionWidth = 72
const actionCircle = 44

export function ChatRow({ gateway, contact, members, menu, onOpen }: { gateway: GatewayModel; contact: Contact; members: Contact[]; menu: MenuEntry[]; onOpen: () => void }) {
  const theme = useTheme()
  const rules = useModel(alertsOf(gateway))
  const isQuiet = rules.isQuiet(contact.id)
  const preview = previewText(contact)
  const when = contact.lastActive === undefined ? null : stamp(contact.lastActive)
  const role = contactRole(contact)
  const needsYou = contact.activity === 'needsYou'
  return (
    <RowSwipes gateway={gateway} contact={contact}>
      <Menu entries={menu} holds onPress={onOpen} style={{ backgroundColor: theme.pane }}>
        <Pressable {...heldForMenu} onPress={onOpen} accessibilityRole="button" accessibilityLabel={rowSpeech(contact, preview, when, isQuiet ? alertsSummary(rules.alerts(contact.id)) : null)} style={({ pressed }) => [styles.row, pressed && { backgroundColor: theme.selection }]}>
          <ContactAvatar contact={contact} members={members} size={48} />
          <View style={styles.words}>
            <View style={styles.line}>
              <Text style={[styles.name, { color: theme.ink }, hasUnread(contact) && styles.strong]} numberOfLines={1}>
                {contact.name}
              </Text>
              {contact.isPinned && <Symbol name="pin.fill" size={11} color={theme.secondary} />}
              {isQuiet && <Symbol name="bell.slash" size={13} color={theme.secondary} />}
              {role && (
                <View style={[styles.role, { borderColor: theme.border }]}>
                  <Text style={{ color: theme.secondary, fontSize: 13 }} numberOfLines={1}>
                    {role}
                  </Text>
                </View>
              )}
              <View style={styles.space} />
              {when && <Text style={{ color: theme.secondary, fontSize: 14 }}>{when}</Text>}
            </View>
            <View style={styles.line}>
              <Text style={[styles.preview, { color: needsYou ? theme.needsYouInk : theme.secondary }]} numberOfLines={1}>
                {preview}
              </Text>
              <UnreadBadge count={contact.unreadCount} isMarked={contact.isMarkedUnread} />
            </View>
          </View>
        </Pressable>
      </Menu>
    </RowSwipes>
  )
}

interface Action {
  label: string
  symbol: string
  color: string
  run: () => void
}

/** Read or Unread to the right, which a full swipe does at once; Snooze or Bring Back, and Pin to the left. Its menu has these too, for VoiceOver, and the rest. */
function RowSwipes({ gateway, contact, children }: { gateway: GatewayModel; contact: Contact; children: ReactNode }) {
  const theme = useTheme()
  const swipe = useRef<SwipeableMethods>(null)
  const isCalm = useReducedMotion()
  const isBot = contact.kind === 'agent'
  const isUnread = hasUnread(contact)
  const did = (name: string, run: () => void) => () => {
    watch('row.swiped', { action: name })
    swipe.current?.close()
    run()
  }

  const leading: Action | null = isUnread
    ? { label: 'Read', symbol: 'envelope.open', color: theme.newLine, run: did('read', () => (isBot ? gateway.markRead(contact) : markRoomRead(gateway, contact.id))) }
    : isBot
      ? {
          label: 'Unread',
          symbol: 'envelope.badge',
          color: theme.newLine,
          run: did('unread', () => {
            gateway.markUnread(contact)
            announce('Marked as unread')
          })
        }
      : null

  const trailing: Action[] = []
  if (contact.snoozedUntil !== undefined) {
    const wake = () => {
      snoozesOf(gateway).wake(contact.id)
      announce(`${contact.name} is back`)
    }
    trailing.push({ label: 'Bring Back', symbol: 'sunrise', color: theme.snooze, run: did('wake', wake) })
  } else {
    if (!contact.isPinned) trailing.push({ label: 'Snooze', symbol: 'moon.zzz', color: theme.snooze, run: did('snooze', () => showSheet(snoozeChoices(gateway, contact), `Snooze ${contact.name}`)) })
    trailing.push({ label: contact.isPinned ? 'Unpin' : 'Pin', symbol: contact.isPinned ? 'pin.slash' : 'pin', color: theme.pin, run: did(contact.isPinned ? 'unpin' : 'pin', () => gateway.sections.setPinned(!contact.isPinned, contact)) })
  }

  return (
    <Swipeable
      ref={swipe}
      friction={1.2}
      overshootFriction={8}
      overshootLeft={false}
      leftThreshold={actionWidth}
      animationOptions={isCalm ? { duration: 1 } : undefined}
      renderLeftActions={leading ? (_, moved) => <Actions actions={[leading]} side={1} moved={moved} /> : undefined}
      renderRightActions={(_, moved) => <Actions actions={trailing} side={-1} moved={moved} />}
      // Let go past its button: that is the button.
      onSwipeableWillOpen={(direction) => direction === SwipeDirection.RIGHT && leading?.run()}
    >
      {children}
    </Swipeable>
  )
}

function Actions({ actions, side, moved }: { actions: Action[]; side: 1 | -1; moved: SharedValue<number> }) {
  return (
    <View style={styles.actions} accessibilityElementsHidden>
      {actions.map((action, index) => (
        <RoundAction key={action.label} action={action} side={side} moved={moved} before={side > 0 ? index : actions.length - 1 - index} />
      ))}
    </View>
  )
}

/**
 * A circle with its word under it, which grows as the row uncovers it, after the `before` ones nearer the edge.
 * It's gone while the row is in place: the row's menu lifts it, and the circle would be seen there.
 */
function RoundAction({ action: { label, symbol, color, run }, side, moved, before }: { action: Action; side: 1 | -1; moved: SharedValue<number>; before: number }) {
  const theme = useTheme()
  const isCalm = useReducedMotion()
  const shown = useAnimatedStyle(() => {
    const uncovered = Math.min(1, Math.max(0, (moved.value * side) / actionWidth - before))
    return { opacity: uncovered, transform: [{ scale: isCalm ? 1 : 0.5 + uncovered / 2 }] }
  })
  return (
    <Animated.View style={[styles.action, shown]}>
      <Pressable onPress={run} style={({ pressed }) => [styles.actionPress, pressed && styles.pressed]}>
        <View style={[styles.circle, { backgroundColor: color }]}>
          <Symbol name={symbol} size={20} color="#ffffff" />
        </View>
        <Text style={[styles.actionWords, { color: theme.secondary }]} numberOfLines={1} maxFontSizeMultiplier={1.2}>
          {label}
        </Text>
      </Pressable>
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  row: { minHeight: rowHeight, flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingVertical: 11 },
  words: { flex: 1, gap: 3 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  space: { flex: 1 },
  name: { fontSize: 17, lineHeight: 22, flexShrink: 1 },
  strong: { fontWeight: '600' },
  role: { flexShrink: 100, borderWidth: StyleSheet.hairlineWidth, borderRadius: 10, paddingHorizontal: 7, paddingVertical: 1 },
  preview: { flex: 1, fontSize: 15.5, lineHeight: 20 },
  actions: { flexDirection: 'row' },
  action: { width: actionWidth },
  actionPress: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3 },
  pressed: { opacity: 0.6 },
  circle: { width: actionCircle, height: actionCircle, borderRadius: actionCircle / 2, alignItems: 'center', justifyContent: 'center' },
  actionWords: { fontSize: 12 }
})
