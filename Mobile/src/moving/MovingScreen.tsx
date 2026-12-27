import { useState } from 'react'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { Button } from '../Controls'
import { useTheme } from '../theme'
import { type Outcome, rehearse } from './rehearse'

/** Trial 14: the move from today's app, rehearsed. */
export function MovingScreen() {
  const theme = useTheme()
  const [outcomes, setOutcomes] = useState<Outcome[]>([])
  const [isRunning, setRunning] = useState(false)
  const words = { color: theme.ink, ...styles.words }
  const run = async () => {
    setRunning(true)
    setOutcomes([])
    await rehearse(setOutcomes).finally(() => setRunning(false))
  }
  return (
    <ScrollView style={{ backgroundColor: theme.pane }} contentContainerStyle={styles.content} contentInsetAdjustmentBehavior="automatic">
      <Text style={words}>Moves made-up sign-ins, drafts and unsent messages from where today’s app keeps them to where the new one does, then reads them back. Your real app and your trial’s own chats aren’t touched.</Text>
      <Button title={isRunning ? 'Rehearsing…' : 'Rehearse the Move'} prominent disabled={isRunning} onPress={() => void run()} />
      <View accessibilityLiveRegion="polite" style={styles.list}>
        {outcomes.map(({ title, passed, words: detail }) => (
          <View key={title} accessible>
            <Text style={[words, styles.title]}>
              {passed ? '✓' : '✗'} {title}
            </Text>
            <Text style={[styles.words, { color: passed ? theme.secondary : theme.danger }]}>{detail}</Text>
          </View>
        ))}
      </View>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 16 },
  list: { gap: 14 },
  words: { fontSize: 16, lineHeight: 21 },
  title: { fontWeight: '700' }
})
