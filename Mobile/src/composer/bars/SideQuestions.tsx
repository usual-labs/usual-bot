/** Questions asked on the side, and their answers: the Bot keeps working, and they stay out of the chat. */
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { SideQuestion } from '@/model/chat/queuedMessage'
import { Words } from '../../chat/Words'
import { useTheme } from '../../theme'
import { BarIcon, Quiet } from './Bar'

export function SideQuestions({ thread }: { thread: ChatThread }) {
  return (
    <View style={styles.all}>
      {thread.sideQuestions.map((question) => (
        <Side key={question.id} question={question} dismiss={() => thread.dismissSideQuestion(question.id)} />
      ))}
    </View>
  )
}

function Side({ question: { question, answer }, dismiss }: { question: SideQuestion; dismiss: () => void }) {
  const theme = useTheme()
  return (
    <View style={[styles.bar, { backgroundColor: theme.floating, borderColor: theme.border }]}>
      <View style={styles.top}>
        <View style={styles.asked}>
          <Text accessibilityRole="header" style={{ color: theme.secondary, fontSize: 13, fontWeight: '600' }}>
            Side question
          </Text>
          <Text numberOfLines={2} style={{ color: theme.ink, fontSize: 15, lineHeight: 20 }}>
            {question}
          </Text>
        </View>
        <BarIcon symbol="xmark" label="Dismiss the side question" onPress={dismiss} />
      </View>
      {answer.kind === 'waiting' && (
        <View style={styles.waiting} accessibilityLiveRegion="polite">
          <ActivityIndicator size="small" />
          <Quiet>Thinking on the side…</Quiet>
        </View>
      )}
      {answer.kind === 'answered' && (
        <ScrollView style={styles.answer} keyboardShouldPersistTaps="handled">
          <Words text={answer.text} />
        </ScrollView>
      )}
      {answer.kind === 'failed' && <Quiet tone="danger">Couldn’t answer: {answer.reason}</Quiet>}
    </View>
  )
}

const styles = StyleSheet.create({
  all: { gap: 6 },
  bar: { gap: 8, borderWidth: 1, borderRadius: 19, borderCurve: 'continuous', paddingHorizontal: 14, paddingVertical: 10 },
  top: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  asked: { flex: 1, gap: 2 },
  waiting: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  answer: { maxHeight: 220 }
})
