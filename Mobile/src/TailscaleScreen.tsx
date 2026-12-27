import { ScrollView, StyleSheet, Switch, Text, View } from 'react-native'
import { useModel } from '@/model/observable'
import { useActiveGateway } from '@/model/react'
import { Button } from './Controls'
import { tailscale } from './phone/tailnet'
import { useTheme } from './theme'

/** The connect screen's switch too: a gateway on your tailnet can't be found without a way there. */
export function TailscaleSwitch() {
  const theme = useTheme()
  const { isOn, isAvailable, state, problem } = useModel(tailscale)
  if (!isAvailable) return null
  const words = state.kind === 'running' ? `Connected as ${state.name}${state.address === '' ? '' : ` (${state.address})`}.` : state.kind === 'needsLogin' ? 'Sign in to add this iPhone to your tailnet.' : state.kind === 'failed' ? 'It couldn’t start. Turn it off and on again.' : 'Starting…'
  return (
    <View style={styles.part}>
      <View style={styles.row}>
        <View style={styles.words}>
          <Text style={{ color: theme.ink, fontSize: 16 }}>Built-in Tailscale</Text>
          <Text style={[styles.small, { color: theme.secondary }]}>Reach Hermes on your tailnet with the Tailscale app off.</Text>
        </View>
        <Switch value={isOn} onValueChange={(on) => tailscale.setOn(on)} accessibilityLabel="Built-in Tailscale" />
      </View>
      {isOn && (
        <Text style={[styles.small, { color: theme.secondary }]} accessibilityLiveRegion="polite">
          {problem ?? words}
        </Text>
      )}
      {isOn && state.kind === 'needsLogin' && <Button title="Sign In to Tailscale" prominent onPress={() => tailscale.signIn()} />}
    </View>
  )
}

export function TailscaleScreen() {
  const theme = useTheme()
  const gateway = useActiveGateway()
  const { isOn, state } = useModel(tailscale)
  return (
    <ScrollView style={{ backgroundColor: theme.pane }} contentContainerStyle={styles.content} contentInsetAdjustmentBehavior="automatic">
      <TailscaleSwitch />
      {gateway && !gateway.isDemo && (
        <>
          <Text style={[styles.small, { color: theme.secondary }]}>After changing it, connect again so the gateway is reached the new way.</Text>
          <Button title="Connect Again" onPress={() => gateway.link?.reconnect()} />
        </>
      )}
      {isOn && state.kind === 'running' && (
        <>
          <Button title="Sign Out of Tailscale" onPress={() => void tailscale.signOut()} />
          <Text style={[styles.small, { color: theme.secondary }]}>Takes usual-bot-trial-iphone out of your tailnet. Your other devices stay.</Text>
        </>
      )}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 16 },
  part: { gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  words: { flex: 1, gap: 2 },
  small: { fontSize: 14, lineHeight: 19 }
})
