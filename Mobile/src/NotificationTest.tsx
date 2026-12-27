import { useCallback, useEffect, useState } from 'react'
import { AppState, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { type AnswerRecord, native } from '../modules/notification-answers'
import { useModel } from '@/model/observable'
import { useActiveGateway } from '@/model/react'
import { seconds } from './answers'
import { Button } from './Controls'
import { every, push } from './push/push'
import { useTheme } from './theme'

const delays = [
  { title: 'In 15 Seconds', seconds: 15 },
  { title: 'In 2 Minutes', seconds: 120 },
  { title: 'In 10 Minutes', seconds: 600 }
]
const time = (at: number) => new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', second: '2-digit' })

/** Posts a notification as if from a Bot, to answer with the app closed or the phone locked, and says how each answer went. */
export function NotificationTest() {
  const gateway = useActiveGateway()
  const theme = useTheme()
  const bots = (gateway?.orderedContacts ?? []).filter((contact) => contact.kind === 'agent')
  const [chosen, setChosen] = useState<string | null>(null)
  const bot = bots.find((item) => item.id === chosen) ?? bots[0]
  const [note, setNote] = useState<string | null>(null)
  const [records, setRecords] = useState<AnswerRecord[]>([])

  const read = useCallback(() => void native?.records().then(setRecords), [])
  useEffect(() => {
    read()
    const watch = AppState.addEventListener('change', (state) => state === 'active' && read())
    return () => watch.remove()
  }, [read])

  const post = async (after: number) => {
    if (!gateway || !bot || !native) return
    if (!(await native.allow())) return setNote('Notifications are off for Usual Bot Trial. Turn them on in Settings.')
    await native.post({ gateway: gateway.id, chat: bot.id, name: bot.name, body: 'This is a test. Hold it, choose Reply and write something.', seconds: after })
    setNote(`Comes at ${time(Date.now() + after * 1000)}. Close the app or lock the phone now.`)
  }

  const words = { color: theme.ink, ...styles.words }
  const small = { color: theme.secondary, ...styles.small }
  return (
    <ScrollView style={{ backgroundColor: theme.pane }} contentContainerStyle={styles.content} contentInsetAdjustmentBehavior="automatic">
      <Text style={words}>Sends you a notification from a Bot. What you answer on it goes to that Bot for real, as if you wrote it in the chat.</Text>
      <View>
        {bots.map((item) => (
          <Pressable key={item.id} onPress={() => setChosen(item.id)} accessibilityRole="radio" accessibilityState={{ checked: item.id === bot?.id }} style={styles.bot}>
            <Text style={[styles.words, { color: theme.ink, fontWeight: item.id === bot?.id ? '700' : '400' }]}>{item.name}</Text>
            {item.id === bot?.id && <Text style={{ color: theme.accent, fontSize: 18, fontWeight: '700' }}>✓</Text>}
          </Pressable>
        ))}
      </View>
      {delays.map((delay) => (
        <Button key={delay.seconds} title={delay.title} disabled={!bot} onPress={() => void post(delay.seconds)} />
      ))}
      {note !== null && (
        <Text style={words} accessibilityLiveRegion="polite">
          {note}
        </Text>
      )}
      <RealPush chosen={bot ?? null} nameOf={(id) => bots.find((item) => item.id === id)?.name ?? id} />
      <Text style={[words, styles.heading]} accessibilityRole="header">
        Your Answers So Far
      </Text>
      {records.length === 0 && <Text style={small}>None yet.</Text>}
      {records.map((record) => (
        <View key={record.id} style={styles.record}>
          <Text style={words}>{record.outcome ?? `Your answer to ${record.name} never finished.`}</Text>
          <Text style={small}>{recordDetail(record)}</Text>
        </View>
      ))}
    </ScrollView>
  )
}

/** Trial 5: through Apple, for the one Bot chosen above. */
function RealPush({ chosen, nameOf }: { chosen: { id: string; name: string } | null; nameOf: (id: string) => string }) {
  const theme = useTheme()
  const { phase, problem, missing, isAvailable, bot } = useModel(push)
  const small = { color: theme.secondary, ...styles.small }
  const isWorking = phase === 'working'
  const isEvery = bot === every
  return (
    <View style={styles.real}>
      <Text style={[styles.words, styles.heading, { color: theme.ink }]} accessibilityRole="header">
        Real Notifications
      </Text>
      {!isAvailable && <Text style={small}>Not yet. They wait for {missing.join(' and ')}.</Text>}
      {isAvailable && <Text style={small}>{isEvery ? 'On for every Bot and room. Usual Bot tells you about them too, so turn its notifications off in iOS’s Settings, or each comes twice.' : bot ? `On for ${nameOf(bot)} only. Your other devices and Usual Bot stay quiet about it until you turn this off.` : 'For the Bot you chose above, and no other. Usual Bot stays quiet about that Bot, and keeps telling you about the rest.'}</Text>}
      {isAvailable && !bot && chosen && <Button title={isWorking ? 'Turning On…' : `Turn On for ${chosen.name}`} disabled={isWorking} onPress={() => void push.turnOn(chosen.id)} />}
      {isAvailable && !isEvery && <Button title="Turn On for Every Bot and Room" disabled={isWorking} onPress={() => void push.turnOn(every)} />}
      {bot && phase === 'failed' && <Button title="Try Again" onPress={() => void push.turnOn(bot)} />}
      {bot && phase === 'on' && <Button title="Send a Test" onPress={() => void push.test()} />}
      {bot && <Button title="Turn Off" disabled={isWorking} onPress={() => void push.turnOff()} />}
      {problem !== null && (
        <Text style={{ color: theme.danger, ...styles.small }} accessibilityRole="alert">
          {problem}
        </Text>
      )}
    </View>
  )
}

/** Where the time went, each part from the end of the one before it. */
export function recordDetail(record: AnswerRecord): string {
  const { code, connected, taken } = record.steps ?? {}
  const parts = [`${time(record.at)}.`, record.startedCode ? 'The app was closed.' : 'The app was asleep or open.']
  const spans: string[] = []
  if (record.startedCode && code) spans.push(`starting ${seconds(code - record.since)}`)
  if (code && connected) spans.push(`connecting ${seconds(connected - code)}`)
  if (connected && taken) spans.push(`sending ${seconds(taken - connected)}`)
  if (spans.length > 0) parts.push(`${spans.join(', ').replace(/^./, (letter) => letter.toUpperCase())}.`)
  return parts.join(' ')
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 12 },
  words: { fontSize: 16, lineHeight: 22 },
  small: { fontSize: 14, lineHeight: 19 },
  real: { gap: 10 },
  heading: { fontWeight: '700', marginTop: 12 },
  bot: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  record: { gap: 2 }
})
