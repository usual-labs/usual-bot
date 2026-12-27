/**
 * A Bot's or a room's picture. A Bot has the one it was given, or its character on a soft circle in
 * its colour; the main Bot, Hermes, wears the app icon. A working Bot has a green dot with a ring
 * growing out of it, one that needs you an amber dot.
 */
import { Image } from 'expo-image'
import { useEffect } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated'
import { agentTint, parseCSSColor } from '@/components/avatar/avatarStyle'
import { type Activity, type Contact, isMainBot } from '@/model/contact'
import { useModel } from '@/model/observable'
import { useApp } from '@/model/react'
import { avatarPicture, mainPicture } from '../avatars'
import { useTheme } from '../theme'

/** `rgb(…)` or `#…` from the Bot's settings, at `alpha`. */
export function tinted(tint: string, alpha: number): string {
  const numbers = tint.match(/^rgb\((\d+) (\d+) (\d+)\)$/)
  if (numbers) return `rgba(${numbers[1]}, ${numbers[2]}, ${numbers[3]}, ${alpha})`
  const colour = parseCSSColor(tint)
  return colour ? `rgba(${Math.round(colour.red * 255)}, ${Math.round(colour.green * 255)}, ${Math.round(colour.blue * 255)}, ${alpha})` : tint
}

type Shown = Pick<Contact, 'id' | 'tint' | 'activity' | 'kind' | 'details'>

export function BotAvatar({ contact, size, showsStatus = true, picture }: { contact: Shown; size: number; showsStatus?: boolean; /** Instead of the one it has: a picture being chosen. */ picture?: string | null }) {
  const theme = useTheme()
  const app = useApp()
  const own = useModel(app.active?.pictures ?? null)?.url(contact.id) ?? null
  const shown = picture === undefined ? own : picture
  const isMain = isMainBot(contact as Contact)
  const round = { width: size, height: size, borderRadius: size / 2 }
  return (
    <View style={{ width: size, height: size }} accessible={false}>
      <View style={[round, styles.clip, { backgroundColor: shown ? theme.pane : isMain ? '#ffffff' : tinted(agentTint(contact.id, contact.tint), 0.28) }, isMain && !shown && { borderWidth: StyleSheet.hairlineWidth, borderColor: theme.border }]}>
        {shown ? (
          <Image source={shown} style={styles.fill} contentFit="cover" />
        ) : isMain ? (
          // The app icon's framing: 104% wide, 3% right of centre, its foot running off the bottom.
          <Image source={mainPicture} style={[styles.fill, { transform: [{ translateX: 0.03 * size }, { translateY: 0.0626 * size }, { scale: 1.04 }] }]} contentFit="contain" />
        ) : (
          // The art keeps a clear margin: this fills more of the circle.
          <Image source={avatarPicture(contact.id)} style={[styles.fill, { transform: [{ scale: 1.15 }] }]} contentFit="contain" />
        )}
      </View>
      {showsStatus && <StatusDot activity={contact.activity} avatar={size} />}
    </View>
  )
}

/** On the avatar's rim at the bottom right. */
export function StatusDot({ activity, avatar }: { activity: Activity; avatar: number }) {
  const theme = useTheme()
  if (activity === 'idle') return null
  const size = Math.max(10, Math.round(avatar * 0.27))
  const inward = avatar * 0.146 - size / 2
  return (
    <View style={{ position: 'absolute', right: inward, bottom: inward }}>
      {activity === 'working' ? <WorkingDot size={size} /> : <View style={[{ width: size, height: size, borderRadius: size / 2, backgroundColor: theme.needsYouInk, borderColor: theme.pane }, styles.ringed]} />}
    </View>
  )
}

/** `plain`: beside words, with no picture under it to stand off from. */
export function WorkingDot({ size, plain = false }: { size: number; plain?: boolean }) {
  const theme = useTheme()
  const isCalm = useReducedMotion()
  const grown = useSharedValue(0)
  useEffect(() => {
    if (isCalm) return
    grown.value = withRepeat(withTiming(1, { duration: 1_600, easing: Easing.out(Easing.quad) }), -1)
    return () => cancelAnimation(grown)
  }, [grown, isCalm])
  const ring = useAnimatedStyle(() => ({ opacity: (1 - grown.value) * 0.5, transform: [{ scale: 1 + grown.value * 1.1 }] }))
  const round = { width: size, height: size, borderRadius: size / 2, backgroundColor: theme.online }
  return (
    <View style={{ width: size, height: size }}>
      {!isCalm && <Animated.View style={[StyleSheet.absoluteFill, round, ring]} />}
      <View style={[round, !plain && [styles.ringed, { borderColor: theme.pane }]]} />
    </View>
  )
}

/** Two of its Bots, one over the other on a diagonal, with the room's dot on the front one. */
export function RoomAvatar({ members, size, activity = 'idle' }: { members: Contact[]; size: number; activity?: Activity }) {
  const theme = useTheme()
  const member = size * 0.68
  const [first, second] = members
  if (!first) return <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: theme.bubble }} />
  return (
    <View style={{ width: size, height: size }} accessible={false}>
      <BotAvatar contact={{ ...first, activity: second ? 'idle' : activity }} size={member} />
      {second && (
        <View style={{ position: 'absolute', left: size - member, top: size - member }}>
          <View style={{ position: 'absolute', left: -2, top: -2, width: member + 4, height: member + 4, borderRadius: member, backgroundColor: theme.pane }} />
          <BotAvatar contact={{ ...second, activity }} size={member} />
        </View>
      )}
    </View>
  )
}

export function ContactAvatar({ contact, members, size, showsStatus = true }: { contact: Contact; members: Contact[]; size: number; showsStatus?: boolean }) {
  return contact.kind === 'room' ? <RoomAvatar members={members} size={size} activity={showsStatus ? contact.activity : 'idle'} /> : <BotAvatar contact={contact} size={size} showsStatus={showsStatus} />
}

/** The unread count, or a plain dot for a chat marked unread. */
export function UnreadBadge({ count, isMarked = false, size = 20 }: { count: number; isMarked?: boolean; size?: number }) {
  const theme = useTheme()
  if (count > 0) {
    return (
      <View style={[styles.count, { minWidth: size, height: size, borderRadius: size / 2, backgroundColor: theme.accent }]}>
        <Text style={{ color: '#ffffff', fontSize: size * 0.62, fontWeight: '600', fontVariant: ['tabular-nums'] }} maxFontSizeMultiplier={1.4}>
          {count}
        </Text>
      </View>
    )
  }
  return isMarked ? <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: theme.accent }} /> : null
}

/** What a picture that stands alone says, on a pinned chat: needs you, unread, or at work. */
export function AvatarBadge({ contact }: { contact: Contact }) {
  const theme = useTheme()
  if (contact.activity === 'needsYou') return <View style={[styles.large, styles.ringed, { backgroundColor: theme.needsYouInk, borderColor: theme.pane }]} />
  if (contact.unreadCount > 0 || (contact.isMarkedUnread && contact.activity !== 'working')) return <UnreadBadge count={contact.unreadCount} isMarked={contact.isMarkedUnread} size={22} />
  return contact.activity === 'working' ? <WorkingDot size={18} /> : null
}

const styles = StyleSheet.create({
  clip: { overflow: 'hidden' },
  fill: { width: '100%', height: '100%' },
  ringed: { borderWidth: 2 },
  large: { width: 18, height: 18, borderRadius: 9 },
  count: { paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center' }
})
