/**
 * In the list's bar while the gateway isn't there, or while the app updates its plugin: what's
 * happening. It opens Settings, where the gateway's state and Try Again are.
 */
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect'
import { useEffect, useState } from 'react'
import { ActivityIndicator, Pressable, StyleSheet, Text } from 'react-native'
import { linkNote, linkNoteDelayMs, linkNoteText } from '@/gateway/linkStatus'
import { gatewayCheckup } from '@/model/checkup/GatewayCheckup'
import { keptPluginWords } from '@/model/checkup/keepPlugin'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { Her } from '../Her'
import { Symbol } from '../Symbol'
import { useTheme } from '../theme'

export function LinkPill({ gateway, onPress }: { gateway: GatewayModel; onPress: () => void }) {
  const theme = useTheme()
  const note = linkNote(useModel(gateway).linkState)
  const keeping = useModel(gateway.plugin).keeping?.kind
  const { isRestarting } = useModel(gatewayCheckup(gateway))
  const [waited, setWaited] = useState(false)
  const isDown = note !== null
  useEffect(() => {
    if (!isDown) return setWaited(false)
    // A quick reconnect shows nothing.
    const timer = setTimeout(() => setWaited(true), linkNoteDelayMs)
    return () => clearTimeout(timer)
  }, [isDown])
  // Hermes restarts in the middle: one line for all of it, not "Connecting…".
  const updating = keeping === 'updating' || keeping === 'done' ? keptPluginWords[keeping] : null
  if (updating === null && (note === null || !waited)) return null
  const words = updating ?? linkNoteText[note!]
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={words} accessibilityHint="Shows your gateway’s connection in Settings" accessibilityLiveRegion="polite">
      <GlassView isInteractive style={[styles.pill, !isLiquidGlassAvailable() && { backgroundColor: theme.floating }]}>
        {keeping === 'done' ? <Symbol name="checkmark" size={16} color={theme.ink} /> : updating === null && note === 'noNetwork' ? <Symbol name="wifi.slash" size={16} color={theme.needsYouInk} /> : keeping === 'updating' ? <Her scene={isRestarting ? 'asleep' : 'puzzle'} from="waiting" size={28} /> : <ActivityIndicator size="small" color={theme.secondary} />}
        <Text style={{ color: theme.ink, fontSize: 15, fontWeight: '500' }} numberOfLines={1} maxFontSizeMultiplier={1.24}>
          {words}
        </Text>
      </GlassView>
    </Pressable>
  )
}

const styles = StyleSheet.create({ pill: { height: 36, borderRadius: 18, flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 14 } })
