/**
 * What a Bot is doing, in the two places Settings › Labs tries besides the line under its name: a
 * capsule over the message box, and a row at the end of the chat. Neither moves anything as it comes
 * and goes: the capsule floats over the chat's last bit of room, and the row keeps its place at rest.
 */
import { type ReactNode, useEffect } from 'react'
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native'
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withRepeat, withTiming } from 'react-native-reanimated'
import { isInAnExchange, useChatStatus } from '@/features/status/useChatStatus'
import type { ChatThread } from '@/model/chat/ChatThread'
import { type ChatStatusAction, type ChatStatusKind, isGoalGoing, statusActionWords } from '@/model/chat/chatStatus'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useLabs } from '@/model/settings/labs'
import { PlainButton } from '../Controls'
import { useUnreachable } from '../composer/bars/useUnreachable'
import { BotAvatar } from '../kit/Avatar'
import { openProfile } from '../profile/BotProfile'
import { Symbol } from '../Symbol'
import { useTheme } from '../theme'
import { openRunning } from './Running'

/** Once round in `ms`; still with Reduce Motion. */
function Turning({ ms, children }: { ms: number; children: ReactNode }) {
  const isCalm = useReducedMotion()
  const turn = useSharedValue(0)
  useEffect(() => {
    if (isCalm) return
    turn.value = withRepeat(withTiming(360, { duration: ms, easing: Easing.linear }), -1)
    return () => cancelAnimation(turn)
  }, [turn, isCalm, ms])
  const style = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.value}deg` }] }))
  return <Animated.View style={style}>{children}</Animated.View>
}

function TypingDot({ after }: { after: number }) {
  const theme = useTheme()
  const isCalm = useReducedMotion()
  const shown = useSharedValue(1)
  useEffect(() => {
    if (isCalm) return
    shown.value = withDelay(after, withRepeat(withTiming(0.3, { duration: 600 }), -1, true))
    return () => cancelAnimation(shown)
  }, [shown, isCalm, after])
  const style = useAnimatedStyle(() => ({ opacity: shown.value }))
  return <Animated.View style={[styles.typing, { backgroundColor: theme.online }, style]} />
}

/** Each state's own shape, so colour is never the only difference. */
function StatusSymbol({ kind }: { kind: ChatStatusKind }) {
  const theme = useTheme()
  switch (kind) {
    case 'working':
      return (
        <Turning ms={1_000}>
          <View style={[styles.ring, { borderColor: theme.online, borderTopColor: 'transparent' }]} />
        </Turning>
      )
    case 'background':
      return (
        <Turning ms={8_000}>
          <View style={[styles.ring, styles.dashed, { borderColor: theme.online }]} />
        </Turning>
      )
    case 'typing':
      return (
        <View style={styles.dots}>
          {[0, 200, 400].map((after) => (
            <TypingDot key={after} after={after} />
          ))}
        </View>
      )
    case 'connecting':
      return <ActivityIndicator size="small" style={styles.busy} />
    case 'goal':
      return <Symbol name="target" size={17} color={theme.online} />
    case 'goalWaiting':
      return <Symbol name="hourglass" size={15} color={theme.secondary} />
    case 'needsYou':
      return <Symbol name="exclamationmark.circle.fill" size={17} color={theme.needsYouInk} />
    case 'noNetwork':
      return <Symbol name="wifi.slash" size={15} color={theme.secondary} />
  }
}

const mostLarge = 1.3

function StatusWords({ kind, words, detail }: { kind: ChatStatusKind; words: string; detail: string | null }) {
  const theme = useTheme()
  const isAsking = kind === 'needsYou'
  return (
    <>
      <View style={styles.symbol}>
        <StatusSymbol kind={kind} />
      </View>
      <Text numberOfLines={1} maxFontSizeMultiplier={mostLarge} style={[styles.words, { color: isAsking ? theme.needsYouInk : theme.ink }]}>
        {words}
      </Text>
      {detail && (
        <Text numberOfLines={1} maxFontSizeMultiplier={mostLarge} style={[styles.detail, { color: theme.secondary }]}>
          {detail}
        </Text>
      )}
    </>
  )
}

function Action({ action, color, disabled = false, onPress }: { action: ChatStatusAction; color: string; disabled?: boolean; onPress: () => void }) {
  const { title, spoken } = statusActionWords[action]
  return (
    <PlainButton onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={spoken} accessibilityState={{ disabled }} hitSlop={{ top: 8, bottom: 8, right: 8 }} style={styles.action}>
      <Text maxFontSizeMultiplier={mostLarge} style={{ color, fontSize: 14, fontWeight: '600', opacity: disabled ? 0.4 : 1 }}>
        {title}
      </Text>
    </PlainButton>
  )
}

/**
 * Over the message box and its bars, with the one thing to do about it. A goal that's going, and what
 * runs in the background, are in here instead of in bars; a tap on the words opens the goal's.
 */
export function StatusCapsule({ gateway, contact, thread, showsGoal, toggleGoal, showCards }: { gateway: GatewayModel; contact: Contact; thread: ChatThread; showsGoal: boolean; toggleGoal: () => void; /** Goes to what waits on you. */ showCards: () => void }) {
  const theme = useTheme()
  const now = useChatStatus(gateway, thread)
  // The bar over the box says more, and has Retry.
  const isUnreachable = useUnreachable(gateway.linkState)
  const { clearBox } = useLabs()
  const isSaid = isUnreachable && !clearBox
  if (!now || (isSaid && (now.status.kind === 'noNetwork' || now.status.kind === 'connecting'))) return null
  const { status, detail, spoken } = now
  const { kind, action } = status
  const isAsking = kind === 'needsYou'
  const hasGoal = status.aside !== null && isGoalGoing(thread.goalPhase)
  const run = () => {
    if (action === 'stopReply') thread.stop()
    else if (action === 'stopGoal') thread.stopGoal()
    else if (action === 'showRunning' && clearBox) openRunning(thread, contact.name)
    // What runs is first on its page.
    else if (action === 'showRunning') openProfile(gateway, contact.id)
    else showCards()
  }
  return (
    <View testID="status-capsule" style={[styles.capsule, { backgroundColor: isAsking ? theme.needsYouFill : theme.floating, borderColor: isAsking ? theme.needsYouInk : theme.border }]}>
      <PlainButton onPress={!hasGoal ? undefined : clearBox ? () => openRunning(thread, contact.name) : toggleGoal} disabled={!hasGoal} accessible accessibilityRole={hasGoal ? 'button' : 'text'} accessibilityLabel={spoken} accessibilityHint={hasGoal ? (clearBox ? 'Shows the goal' : 'Shows or hides the goal') : undefined} accessibilityState={hasGoal && !clearBox ? { expanded: showsGoal } : undefined} style={styles.said}>
        <StatusWords kind={kind} words={status.words} detail={detail} />
      </PlainButton>
      {action && <Action action={action} color={isAsking ? theme.needsYouInk : theme.ink} disabled={action === 'stopGoal' && !thread.canChangeGoal} onPress={run} />}
    </View>
  )
}

/** After the last message, where the Bot's next one goes. What waits on you is a card there already. */
export function StatusRow({ gateway, contact, thread }: { gateway: GatewayModel; contact: Contact; thread: ChatThread }) {
  const theme = useTheme()
  const { clearBox } = useLabs()
  const now = useChatStatus(gateway, thread)
  if (!now || now.status.kind === 'needsYou' || isInAnExchange(thread, now.status)) return <View style={styles.slot} />
  const { status, detail, spoken } = now
  const { kind } = status
  const isOutline = kind === 'background' || kind === 'noNetwork' || kind === 'connecting'
  return (
    <View testID="status-row" style={styles.slot}>
      <BotAvatar contact={contact} size={28} showsStatus={false} />
      <View style={[styles.bubble, isOutline ? [styles.dashedEdge, { borderColor: theme.secondary }] : { backgroundColor: theme.bubble, borderColor: theme.bubble }]}>
        <View accessible accessibilityRole="text" accessibilityLabel={spoken} style={styles.said}>
          <StatusWords kind={kind} words={status.words} detail={detail} />
        </View>
        {status.action === 'showRunning' && <Action action="showRunning" color={theme.ink} onPress={() => (clearBox ? openRunning(thread, contact.name) : openProfile(gateway, contact.id))} />}
      </View>
    </View>
  )
}

/** The capsule's, and what the end of the chat leaves for it (`Frame`). */
export const capsuleHeight = 34

const styles = StyleSheet.create({
  capsule: { alignSelf: 'center', maxWidth: '94%', height: capsuleHeight, borderRadius: capsuleHeight / 2, borderWidth: 1, paddingHorizontal: 13, flexDirection: 'row', alignItems: 'center', gap: 12, zIndex: 1 },
  said: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 7 },
  symbol: { minWidth: 18, alignItems: 'center', justifyContent: 'center' },
  words: { flexShrink: 1, fontSize: 14, fontWeight: '500' },
  detail: { fontSize: 14, fontVariant: ['tabular-nums'] },
  action: { height: capsuleHeight, justifyContent: 'center' },
  ring: { width: 14, height: 14, borderRadius: 7, borderWidth: 2 },
  dashed: { borderStyle: 'dashed' },
  dots: { flexDirection: 'row', gap: 3 },
  typing: { width: 5, height: 5, borderRadius: 2.5 },
  busy: { transform: [{ scale: 0.7 }] },
  slot: { height: 46, paddingTop: 10, flexDirection: 'row', alignItems: 'center', gap: 8 },
  bubble: { flexShrink: 1, height: 36, borderRadius: 18, borderWidth: 1, paddingHorizontal: 13, flexDirection: 'row', alignItems: 'center', gap: 12 },
  dashedEdge: { borderStyle: 'dashed' }
})
