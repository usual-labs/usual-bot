/** Under the chat's name, over the conversation: Find, the way back from a quote, why a jump couldn't happen, and what you pinned. */
import { type ComponentRef, useEffect, useRef } from 'react'
import { StyleSheet, Text, TextInput, View } from 'react-native'
import { announce } from '@/components/announce'
import type { ChatFinder } from '@/features/thread/chatFinder'
import { chatKeeps } from '@/model/chat/chatKeeps'
import type { PinnedMessage } from '@/model/chat/pinnedMessage'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { PlainButton } from '../Controls'
import { Symbol } from '../Symbol'
import { useTheme } from '../theme'

export function FindBars({ gateway, contact, finder }: { gateway: GatewayModel; contact: Contact; finder: ChatFinder }) {
  const theme = useTheme()
  useModel(finder)
  const keeps = useModel(chatKeeps(gateway))
  const pins = keeps.pins(contact.id)
  const count = pins.length
  useEffect(() => finder.resetPinShown(), [finder, count])
  const look = [styles.bar, { backgroundColor: theme.floating, borderColor: theme.border }]
  return (
    <>
      {finder.isFinding && <Find finder={finder} title={contact.kind === 'room' ? 'Find in this room' : 'Find in this chat'} />}
      {finder.back !== null && (
        <View style={[look, styles.small]}>
          <PlainButton onPress={() => finder.goBack()} accessibilityRole="button" style={styles.back}>
            <Symbol name="arrow.turn.left.down" size={14} color={theme.ink} />
            <Text style={{ color: theme.ink, fontSize: 14, fontWeight: '500' }}>{finder.backLabel}</Text>
          </PlainButton>
          <Tap symbol="xmark" label="Stay here" onPress={() => finder.dropBack()} />
        </View>
      )}
      {finder.notice !== null && (
        <View style={[look, styles.small, styles.notice]}>
          <Text style={{ color: theme.secondary, fontSize: 14 }}>{finder.notice}</Text>
        </View>
      )}
      {count > 0 && (
        <Pinned
          finder={finder}
          pins={pins}
          unpin={(pin) => {
            keeps.setPins(
              contact.id,
              keeps.pins(contact.id).filter((other) => other !== pin)
            )
            announce('Unpinned')
          }}
        />
      )}
    </>
  )
}

function Find({ finder, title }: { finder: ChatFinder; title: string }) {
  const theme = useTheme()
  const field = useRef<ComponentRef<typeof TextInput>>(null)
  const requests = finder.focusRequests
  useEffect(() => field.current?.focus(), [requests])
  const count = finder.countText
  const hasNone = finder.matches.length === 0
  return (
    <>
      <View style={[styles.bar, { backgroundColor: theme.floating, borderColor: theme.border }]}>
        <Symbol name="magnifyingglass" size={16} color={theme.secondary} />
        <TextInput ref={field} value={finder.query} onChangeText={(words) => finder.setQuery(words)} onSubmitEditing={() => finder.step(1)} submitBehavior="submit" placeholder={title} placeholderTextColor={theme.secondary} accessibilityLabel={title} accessibilityValue={count ? { text: count } : undefined} autoCorrect={false} autoCapitalize="none" returnKeyType="search" style={[styles.field, { color: theme.ink }]} />
        <Text style={{ color: theme.secondary, fontSize: 13, fontVariant: ['tabular-nums'] }} accessibilityLiveRegion="polite">
          {count}
        </Text>
        <Tap symbol="chevron.up" label="Earlier Match" onPress={() => finder.step(1)} disabled={hasNone} />
        <Tap symbol="chevron.down" label="Later Match" onPress={() => finder.step(-1)} disabled={hasNone} />
        <PlainButton onPress={() => finder.close()} accessibilityRole="button" hitSlop={8}>
          <Text style={{ color: theme.ink, fontSize: 16, fontWeight: '600' }}>Done</Text>
        </PlainButton>
      </View>
      {!finder.hasAll() && <Text style={[styles.partial, { color: theme.secondary, backgroundColor: theme.floating }]}>Finds only the messages loaded on this iPhone.</Text>}
    </>
  )
}

/** One pin at a time, the last one first. A tap shows it and moves on to the next. */
function Pinned({ finder, pins, unpin }: { finder: ChatFinder; pins: PinnedMessage[]; unpin: (pin: PinnedMessage) => void }) {
  const theme = useTheme()
  const order = [...pins].reverse()
  const index = Math.min(finder.pinShown, order.length - 1)
  const pin = order[index]!
  const heading = order.length > 1 ? `Pinned ${index + 1} of ${order.length}` : 'Pinned'
  return (
    <View style={[styles.bar, { backgroundColor: theme.floating, borderColor: theme.border }]}>
      <PlainButton
        onPress={() => {
          finder.goToPin(pin)
          finder.showNextPin(order.length)
        }}
        accessibilityRole="button"
        accessibilityLabel={`${heading}. ${pin.author}: ${pin.excerpt}`}
        accessibilityHint={order.length > 1 ? 'Shows it, then the next pin' : 'Shows it in the conversation'}
        style={styles.pin}
      >
        <Symbol name="pin.fill" size={14} color={theme.foundBorder} />
        <View style={styles.words}>
          <Text style={{ color: theme.secondary, fontSize: 12, fontWeight: '600' }}>{heading}</Text>
          <Text style={{ color: theme.ink, fontSize: 14 }} numberOfLines={1}>
            {pin.author}: {pin.excerpt}
          </Text>
        </View>
      </PlainButton>
      <Tap symbol="pin.slash" label="Unpin" onPress={() => unpin(pin)} />
    </View>
  )
}

function Tap({ symbol, label, onPress, disabled = false }: { symbol: string; label: string; onPress: () => void; disabled?: boolean }) {
  const theme = useTheme()
  return (
    <PlainButton onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} hitSlop={6} style={[styles.tap, disabled && { opacity: 0.35 }]}>
      <Symbol name={symbol} size={16} color={theme.ink} />
    </PlainButton>
  )
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 46, borderWidth: 1, borderRadius: 23, borderCurve: 'continuous', paddingHorizontal: 14 },
  small: { alignSelf: 'center', minHeight: 40 },
  notice: { paddingHorizontal: 16 },
  back: { flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: 40 },
  field: { flex: 1, fontSize: 16, minHeight: 44, paddingVertical: 0 },
  partial: { alignSelf: 'center', fontSize: 12, borderRadius: 11, overflow: 'hidden', paddingHorizontal: 10, paddingVertical: 4 },
  pin: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 46 },
  words: { flexShrink: 1 },
  tap: { width: 30, height: 36, alignItems: 'center', justifyContent: 'center' }
})
