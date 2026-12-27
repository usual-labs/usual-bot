import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import { useEffect, useState } from 'react'
import { ScrollView, Share, StyleSheet, Text, TextInput, View } from 'react-native'
import { useModel } from '@/model/observable'
import { measuredWords, type Trial, type TrialRun, type Verdict } from '@/model/watch/trials'
import { native } from '../../modules/trial-watch'
import { Button, Card } from '../Controls'
import type { Screens } from '../screens'
import { useTheme } from '../theme'
import { minutes } from './TrialBar'
import { trialScreens } from './list'
import { trials } from './trials'

const when = (at: number) => new Date(at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

/** Every trial: what to do, start and done, and what was measured. */
export function TrialsScreen({ navigation }: NativeStackScreenProps<Screens, 'Trials'>) {
  const theme = useTheme()
  const { running, list } = useModel(trials)
  const [open, setOpen] = useState<string | null>(running?.trial ?? null)
  const words = { color: theme.secondary, ...styles.words }
  return (
    <ScrollView style={{ backgroundColor: theme.pane }} contentContainerStyle={styles.content} contentInsetAdjustmentBehavior="automatic" keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
      <Text style={words}>Start a trial, do its steps, then come back and tap Done. The app writes down what it measured, never what you or a Bot wrote. Nothing leaves this iPhone unless you share it.</Text>
      {running && <Running run={running} key={running.key} />}
      {list.map((trial) => (
        <Item key={trial.id} trial={trial} isOpen={open === trial.id} onOpen={() => setOpen(open === trial.id ? null : trial.id)} onStart={() => navigation.popToTop()} onScreen={(screen) => navigation.navigate(screen)} />
      ))}
      <Logs />
    </ScrollView>
  )
}

type OwnScreen = NonNullable<(typeof trialScreens)[string]>['screen']

function Item({ trial, isOpen, onOpen, onStart, onScreen }: { trial: Trial; isOpen: boolean; onOpen: () => void; onStart: () => void; onScreen: (screen: OwnScreen) => void }) {
  const theme = useTheme()
  const { running } = useModel(trials)
  const last = trials.last(trial.id)
  const own = trialScreens[trial.id]
  const state = running?.trial === trial.id ? 'Running' : trial.waitsFor ? 'Waiting' : last === null ? 'Not tried' : last.verdict === 'right' ? 'Felt right' : last.verdict === 'wrong' ? 'Felt wrong' : 'Stopped'
  return (
    <View style={[styles.item, { borderColor: theme.border }]}>
      <Text onPress={onOpen} accessibilityRole="button" accessibilityState={{ expanded: isOpen }} style={[styles.title, { color: theme.ink }]}>
        {trial.number}. {trial.title}
        <Text style={{ color: last?.verdict === 'wrong' ? theme.danger : theme.secondary, fontWeight: '400' }}> · {state}</Text>
      </Text>
      {isOpen && (
        <>
          {trial.steps.map((step, index) => (
            <Text key={step} style={[styles.words, { color: theme.ink }]}>
              {index + 1}. {step}
            </Text>
          ))}
          <Text style={[styles.words, { color: theme.secondary }]}>Passes when: {trial.passes}</Text>
          {trial.waitsFor && <Text style={[styles.words, { color: theme.needsYouInk }]}>Waits for: {trial.waitsFor}</Text>}
          {last && <Result run={last} />}
          <Button
            title={last ? 'Start Again' : 'Start'}
            prominent
            disabled={running !== null || trial.waitsFor !== undefined}
            onPress={() => {
              trials.start(trial.id)
              // One with a screen of its own starts there.
              if (own) onScreen(own.screen)
              else onStart()
            }}
          />
          {own && <Button title={own.title} onPress={() => onScreen(own.screen)} />}
        </>
      )}
    </View>
  )
}

/** The trial under way: what's measured so far, and how it felt. */
function Running({ run }: { run: TrialRun }) {
  const theme = useTheme()
  const [note, setNote] = useState('')
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  const trial = trials.trial(run.trial)
  const done = (verdict: Verdict) => trials.end(verdict, note)
  return (
    <Card title={`Running: ${trial?.number}. ${trial?.title}`}>
      <Text style={[styles.words, { color: theme.ink }]}>{minutes(now - run.started)} so far</Text>
      {measuredWords(run.measures).map((line) => (
        <Text key={line} style={[styles.words, { color: theme.secondary }]}>
          {line}
        </Text>
      ))}
      <TextInput
        value={note}
        onChangeText={setNote}
        placeholder="What was off? (optional)"
        placeholderTextColor={theme.secondary}
        accessibilityLabel="A note about this trial"
        multiline
        style={[styles.note, { color: theme.ink, borderColor: theme.border }]}
      />
      <View style={styles.row}>
        <Button title="Felt Right" fills onPress={() => done('right')} />
        <Button title="Felt Wrong" fills onPress={() => done('wrong')} />
      </View>
      <Button title="Mark This Moment" onPress={() => trials.mark()} hint="Notes in the log that something was wrong now" />
    </Card>
  )
}

function Result({ run }: { run: TrialRun }) {
  const theme = useTheme()
  return (
    <View style={[styles.result, { backgroundColor: theme.bubble }]}>
      <Text style={[styles.words, { color: theme.ink }]}>
        {when(run.started)}, {minutes((run.ended ?? run.started) - run.started)}
        {run.note === '' ? '' : `. ${run.note}`}
      </Text>
      {measuredWords(run.measures).map((line) => (
        <Text key={line} style={[styles.small, { color: theme.secondary }]}>
          {line}
        </Text>
      ))}
    </View>
  )
}

/** The log itself, to send somewhere by hand. */
function Logs() {
  const theme = useTheme()
  const [size, setSize] = useState<string | null>(null)
  useEffect(() => {
    void native?.files().then((files) => setSize(`${files.length} files, ${Math.max(1, Math.round(files.reduce((sum, file) => sum + file.bytes, 0) / 1024))} KB`))
  }, [])
  if (!native) return null
  const share = async () => {
    const current = (await native!.files()).find((file) => file.isCurrent)
    if (current) await Share.share({ url: current.uri })
  }
  return (
    <Card title="Log">
      <Text style={[styles.words, { color: theme.secondary }]}>
        {size === null ? 'Counting…' : size}. They’re in Files › On My iPhone › Usual Bot Trial › Log. A Mac this iPhone trusts can read them too.
      </Text>
      <Button title="Share Today’s Log" onPress={() => void share()} />
    </Card>
  )
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 14 },
  words: { fontSize: 15, lineHeight: 21 },
  small: { fontSize: 13, lineHeight: 18 },
  item: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 12, gap: 8 },
  title: { fontSize: 17, fontWeight: '600', lineHeight: 23, minHeight: 30 },
  note: { borderWidth: 1, borderRadius: 12, padding: 12, minHeight: 64, fontSize: 16 },
  row: { flexDirection: 'row', gap: 10 },
  result: { borderRadius: 12, padding: 12, gap: 2 }
})
