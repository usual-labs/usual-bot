/**
 * The Bot's screen at the end of its chat (Settings › Labs): what it's doing on its computer or in its browser,
 * and, when its reply asks you to do a step there, that and what to do about it. Its size stays the same while
 * the Bot works, so the chat doesn't move.
 */
import { useIsFocused } from '@react-navigation/native'
import { Image } from 'expo-image'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useFinishAsk, useLivePicture, useStill } from '@/features/screen/useLiveScreen'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { useApp } from '@/model/react'
import type { BotMachine } from '@/model/screen/setUpAsk'
import { Button, PlainButton } from '../Controls'
import { navigation } from '../navigation'
import { phoneHub } from '../screen/ways'
import { Symbol } from '../Symbol'
import { useTheme } from '../theme'
import { sideRoom } from './Bubble'

const names = { computer: 'Computer', browser: 'Browser' } as const

export function LiveScreen({ gateway, contact, thread, machine }: { gateway: GatewayModel; contact: Contact; thread: ChatThread; machine: BotMachine }) {
  const theme = useTheme()
  const hub = phoneHub(useApp())
  // Under the full view, nobody sees it. The list keeps its last rows drawn, so further up in the chat it goes on.
  const { picture, isCurrent, note, title, opens, hide } = useLivePicture(hub, gateway, contact, thread, machine, useIsFocused())
  useModel(thread)
  const still = useStill(hub, gateway, contact)
  const { screen } = still
  useModel(screen)
  const { isFinishing, finish } = useFinishAsk(still, thread)
  const ask = machine === 'computer' ? thread.computerAsk : null
  const { id, name } = contact
  const isOnline = gateway.linkState.isOnline || gateway.isDemo
  const open = () => {
    if (navigation.isReady()) navigation.navigate(names[machine], { id, name })
  }
  const takeOver = () => {
    if (!screen.isDemo) screen.takeOverOnceLive()
    open()
  }
  return (
    <View testID="live-screen" style={[styles.card, { backgroundColor: theme.bubble, borderColor: theme.border }]}>
      <View style={styles.top}>
        <Symbol name={machine === 'computer' ? 'display' : 'globe'} size={17} color={theme.secondary} />
        <Text style={{ color: theme.ink, fontSize: 15, fontWeight: '500' }}>{names[machine]}</Text>
        <Text numberOfLines={1} style={{ flex: 1, color: theme.secondary, fontSize: 14 }}>
          {title ?? ''}
        </Text>
        {(ask || hide) && (
          <PlainButton onPress={() => (ask ? thread.skipComputerAsk() : hide?.())} accessibilityRole="button" accessibilityLabel={ask ? 'Skip' : 'Hide'} accessibilityHint={`Puts this away. Nothing is sent to ${name}.`} hitSlop={hideSlop}>
            <Symbol name="xmark" size={15} color={theme.secondary} />
          </PlainButton>
        )}
      </View>
      {ask && (
        <View style={styles.asked}>
          <Text accessibilityRole="header" style={{ color: theme.ink, fontSize: 16, lineHeight: 21, fontWeight: '600' }}>
            Action needed
          </Text>
          <Text numberOfLines={5} style={{ color: theme.secondary, fontSize: 15, lineHeight: 20 }}>
            {ask.why}
          </Text>
        </View>
      )}
      <Pressable onPress={open} disabled={!opens} accessibilityRole={opens ? 'button' : 'image'} accessibilityLabel={opens ? `Open ${name}’s ${names[machine]}` : `The last page in ${name}’s Browser`} accessibilityValue={note ? { text: note } : undefined} style={[styles.picture, { borderColor: theme.border }]}>
        {/* The picture before stays until the next is ready, so it doesn't flash. Never kept on the phone: it can show anything. */}
        {picture && <Image source={picture} contentFit="contain" cachePolicy="none" style={[StyleSheet.absoluteFill, { opacity: isCurrent ? 1 : 0.5 }]} accessible={false} />}
        {note && (
          <Text numberOfLines={1} style={styles.note}>
            {note}
          </Text>
        )}
      </Pressable>
      {ask && screen.problem && <Text style={{ color: theme.danger, fontSize: 14, lineHeight: 19 }}>{screen.problem}</Text>}
      {ask && (
        <View style={styles.buttons}>
          {/* It sends a message, which starts a reply. */}
          <Button title="I’m Done" fills hint={`Hands the computer back if you have it, and tells ${name} to carry on`} disabled={isFinishing || (!thread.canSend && !thread.isDemo) || !isOnline} onPress={() => void finish()} />
          <Button title="Take Over" fills prominent hint={`Opens ${name}’s screen and gives you control. ${name} waits until you hand it back.`} disabled={!isOnline} onPress={takeOver} />
        </View>
      )}
    </View>
  )
}

/** Makes the mark 44 points to a finger. Below, it stops where the picture starts, which takes taps of its own. */
const hideSlop = { top: 16, bottom: 13, left: 15, right: 15 }

const styles = StyleSheet.create({
  card: { marginTop: 10, marginRight: sideRoom, borderWidth: 1, borderRadius: 28, borderCurve: 'continuous', padding: 12, gap: 10 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 22, paddingHorizontal: 4 },
  asked: { gap: 2, paddingHorizontal: 4 },
  picture: { width: '100%', aspectRatio: 1.6, borderRadius: 12, borderWidth: 1, overflow: 'hidden', backgroundColor: '#000000', justifyContent: 'flex-end', padding: 7 },
  note: { alignSelf: 'flex-start', color: '#ffffff', fontSize: 12, backgroundColor: 'rgba(0, 0, 0, 0.6)', borderRadius: 9, overflow: 'hidden', paddingHorizontal: 8, paddingVertical: 3 },
  buttons: { flexDirection: 'row', gap: 10 }
})
