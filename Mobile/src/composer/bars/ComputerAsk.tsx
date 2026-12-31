/**
 * The Bot's newest reply asks you to do a step on its computer: a sign-in, a code, a payment. Its
 * own sentence, a picture of the screen, and the way there. Nothing on the gateway waits for it.
 */
import { Image } from 'expo-image'
import { useEffect, useMemo, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { useApp } from '@/model/react'
import { type ScreenStill, screenStill } from '@/model/screen/screenStill'
import { Button } from '../../Controls'
import { navigation } from '../../navigation'
import { phoneHub } from '../../screen/ways'
import { LeadSymbol } from '../../Symbol'
import { useTheme } from '../../theme'

interface AskProps {
  gateway: GatewayModel
  contact: Contact
  thread: ChatThread
}

function useComputer({ gateway, contact }: AskProps) {
  const app = useApp()
  const screen = useModel(useMemo(() => phoneHub(app).screen(gateway, contact), [app, gateway, contact]))
  const still = useModel(useMemo(() => screenStill(screen, () => gateway.onlineLink), [screen, gateway]))
  return { screen, still }
}

/** Whether it can show: only a gateway with a picture of the screen does. Drawn always, as its showing waits on this. */
export function ComputerReadiness(props: AskProps) {
  const { gateway, thread } = props
  const { screen, still } = useComputer(props)
  const isReady = gateway.isDemo || still.offersHandoff
  const asks = gateway.linkState.isOnline && still.offersStill === null && screen.hasScreen && screen.status?.running === true
  useEffect(() => {
    if (asks) void still.refreshStill()
  }, [asks, still])
  useEffect(() => thread.setComputerReady(isReady), [thread, isReady])
  return null
}

export function ComputerAsk(props: AskProps) {
  const theme = useTheme()
  const { gateway, contact, thread } = props
  const { screen, still } = useComputer(props)
  const [isFinishing, setFinishing] = useState(false)
  const ask = thread.computerAsk
  if (!ask) return null
  const { id, name } = contact
  const open = () => {
    if (navigation.isReady()) navigation.navigate('Computer', { id, name })
  }
  /** Gives control back first. When that fails nothing is said: the Bot couldn't use its computer yet. */
  const finish = async () => {
    setFinishing(true)
    try {
      if (screen.control === 'you') await screen.handBack()
      if (screen.control !== 'you') thread.finishComputerAsk()
    } finally {
      setFinishing(false)
    }
  }
  return (
    <View style={[styles.card, { backgroundColor: theme.floating, borderColor: theme.border }]}>
      <View style={styles.top}>
        <Pressable onPress={open} accessible={false}>
          <Still still={still} />
        </Pressable>
        <View style={styles.asked}>
          <View style={styles.title}>
            <LeadSymbol name="display" size={16} line={20} color={theme.needsYouInk} />
            <Text accessibilityRole="header" style={{ flex: 1, color: theme.ink, fontSize: 15, lineHeight: 20, fontWeight: '600' }}>
              {name} needs you at its computer
            </Text>
          </View>
          <Text numberOfLines={3} style={{ color: theme.secondary, fontSize: 14, lineHeight: 19 }}>
            {ask.why}
          </Text>
          {screen.problem && <Text style={{ color: theme.danger, fontSize: 13, lineHeight: 18 }}>{screen.problem}</Text>}
        </View>
      </View>
      <View style={styles.buttons}>
        <Button title="Skip" fills hint={`Puts this away. Nothing is sent to ${name}.`} onPress={() => thread.skipComputerAsk()} />
        <Button title="Open Screen" fills prominent hint={`Shows ${name}’s screen live, where you can take over`} onPress={open} />
      </View>
      {/* It sends a message, which starts a reply. */}
      <Button title={`Tell ${name} to Carry On`} hint="Hands the computer back if you have it, and sends “I’m done on your computer. Please carry on.”" disabled={isFinishing || (!thread.canSend && !thread.isDemo) || (!gateway.linkState.isOnline && !gateway.isDemo)} onPress={() => void finish()} />
    </View>
  )
}

/** The screen as it was a moment ago, kept fresh while it's in sight. */
function Still({ still }: { still: ScreenStill }) {
  useEffect(() => {
    still.shown(true)
    return () => still.shown(false)
  }, [still])
  return (
    <View style={styles.still}>
      {still.still && <Image source={still.still} contentFit="contain" style={[StyleSheet.absoluteFill, { opacity: still.isCurrent ? 1 : 0.5 }]} accessible={false} />}
      {still.note && (
        <Text numberOfLines={1} style={styles.note}>
          {still.note}
        </Text>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  card: { gap: 10, borderWidth: 1, borderRadius: 28, borderCurve: 'continuous', padding: 12 },
  top: { flexDirection: 'row', gap: 12 },
  asked: { flex: 1, gap: 3 },
  title: { flexDirection: 'row', alignItems: 'flex-start', gap: 7 },
  buttons: { flexDirection: 'row', gap: 10 },
  still: { width: 116, height: 72, borderRadius: 12, overflow: 'hidden', backgroundColor: '#000000', justifyContent: 'flex-end', padding: 5 },
  note: { alignSelf: 'flex-start', color: '#ffffff', fontSize: 11, backgroundColor: 'rgba(0, 0, 0, 0.6)', borderRadius: 8, overflow: 'hidden', paddingHorizontal: 7, paddingVertical: 2 }
})
