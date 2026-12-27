import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import { Image } from 'expo-image'
import { useEffect, useState } from 'react'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useActiveGateway } from '@/model/react'
import { useModel } from '@/model/observable'
import type { CallEngine } from '@/model/voice/callThread'
import { avatarPicture } from '../avatars'
import { Button } from '../Controls'
import type { Screens } from '../screens'
import { useTheme } from '../theme'
import { minutes } from '../trials/TrialBar'
import { type Call, calls, engines } from './current'

/** A call with a Bot: choose whose ears and voice it has, then talk. */
export function CallScreen({ route, navigation }: NativeStackScreenProps<Screens, 'Call'>) {
  const gateway = useActiveGateway()
  const theme = useTheme()
  const insets = useSafeAreaInsets()
  const { current } = useModel(calls)
  const { id } = route.params
  const contact = gateway?.contact(id)
  if (!gateway || !contact) return <View style={[styles.screen, { backgroundColor: theme.pane }]} />
  return (
    <View style={[styles.screen, { backgroundColor: theme.pane, paddingBottom: insets.bottom + 16 }]}>
      <View style={styles.top}>
        <Image source={gateway.pictures.url(id) ?? avatarPicture(id)} style={styles.picture} accessible={false} />
        <Text style={[styles.name, { color: theme.ink }]} accessibilityRole="header">
          {contact.name}
        </Text>
      </View>
      {current?.chat === id ? (
        <Running call={current} name={contact.name} onEnd={() => navigation.goBack()} />
      ) : (
        <ScrollView contentContainerStyle={styles.choices}>
          {current && <Text style={[styles.words, { color: theme.secondary }]}>You’re on a call with {current.bot}. Starting this one ends it.</Text>}
          {engines.map((engine) => (
            <View key={engine.name} style={styles.choice}>
              <Button title={engine.title} onPress={() => calls.start(gateway, id, engine.name)} />
              <Text style={[styles.small, { color: theme.secondary }]}>{engine.about}</Text>
            </View>
          ))}
        </ScrollView>
      )}
    </View>
  )
}

const phaseWords = (engine: CallEngine, name: string, needsYou: boolean): string => {
  const { phase } = engine
  if (phase.kind === 'failed') return phase.message
  if (phase.kind === 'speaking') return `${name} is speaking`
  if (phase.kind === 'thinking') return needsYou ? 'Waiting for your OK in the chat' : 'Thinking'
  if (phase.kind === 'listening') return engine.muted ? 'Muted' : 'Listening'
  return phase.kind === 'starting' ? 'Connecting' : 'Call ended'
}

function Running({ call, name, onEnd }: { call: Call; name: string; onEnd: () => void }) {
  const theme = useTheme()
  const gateway = useActiveGateway()
  const engine = useModel(call.engine)
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  const failed = engine.phase.kind === 'failed'
  return (
    <>
      <Text style={[styles.phase, { color: failed ? theme.danger : theme.secondary }]} accessibilityLiveRegion="polite">
        {phaseWords(engine, name, gateway?.existingThread(call.chat)?.needsYou === true)}
        {failed ? '' : ` · ${minutes(Math.max(0, now - call.started))}`}
      </Text>
      <View style={styles.dots} accessible={false}>
        {engine.levels.map((level, index) => (
          <View key={index} style={[styles.dot, { height: 6 + 44 * level, backgroundColor: engine.phase.kind === 'speaking' ? theme.accent : theme.ink }]} />
        ))}
      </View>
      <ScrollView style={styles.screen} contentContainerStyle={styles.transcript}>
        {engine.transcript.slice(-12).map((line) => (
          <Text key={line.id} style={[styles.words, { color: line.fromYou ? theme.secondary : theme.ink }]}>
            {line.text}
          </Text>
        ))}
        {engine.heard !== '' && <Text style={[styles.words, { color: theme.secondary, fontStyle: 'italic' }]}>{engine.heard}</Text>}
      </ScrollView>
      <View style={styles.row}>
        <Button title={engine.muted ? 'Unmute' : 'Mute'} fills disabled={failed} onPress={() => (engine.muted = !engine.muted)} />
        <Button
          title={failed ? 'Close' : 'End Call'}
          fills
          prominent
          onPress={() => {
            calls.hangUp()
            onEnd()
          }}
        />
      </View>
    </>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  top: { alignItems: 'center', gap: 10, paddingTop: 28 },
  picture: { width: 96, height: 96, borderRadius: 48 },
  name: { fontSize: 24, fontWeight: '700' },
  phase: { fontSize: 16, lineHeight: 22, textAlign: 'center', paddingHorizontal: 24, paddingTop: 6 },
  dots: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 5, height: 64 },
  dot: { width: 6, borderRadius: 3 },
  transcript: { paddingHorizontal: 20, paddingVertical: 8, gap: 10 },
  words: { fontSize: 16, lineHeight: 23 },
  small: { fontSize: 14, lineHeight: 19 },
  choices: { padding: 20, gap: 18 },
  choice: { gap: 6 },
  row: { flexDirection: 'row', gap: 12, paddingHorizontal: 20, paddingTop: 10 }
})
