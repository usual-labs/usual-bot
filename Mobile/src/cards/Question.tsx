/** A Bot's questions. One with one answer is answered by a tap, or in the message box; more than that is a form. */
import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { type Answers, isComplete, questionAnswers } from '@/features/thread/cards/cardWords'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { ClarifyPrompt } from '@/model/chat/prompts'
import { watch } from '@/model/watch/watch'
import { Button, Field } from '../Controls'
import { useTheme } from '../theme'
import { Card, Reconnecting, Side, Words } from './Card'

/** A, B, C… for a choice. Past Z, the number. */
const letter = (index: number) => (index < 26 ? String.fromCharCode(65 + index) : String(index + 1))

export function Question({ prompt, thread, name }: { prompt: ClarifyPrompt; thread: ChatThread; name: string }) {
  const [picked, setPicked] = useState<Answers>({})
  const [typed, setTyped] = useState<Record<string, string>>({})
  const canAnswer = thread.answersGo
  const answer = (answers: Answers) => {
    watch('card.answered', { card: 'question', questions: prompt.questions.length })
    thread.answerQuestion(prompt, answers)
  }
  const skip = () => {
    watch('card.answered', { card: 'question', answer: 'skip' })
    thread.skipQuestion(prompt)
  }
  const only = prompt.questions[0]
  if (only && thread.questionTheBoxAnswers?.id === prompt.id) {
    return (
      <Card title={only.text} symbol="questionmark.bubble" dismiss={canAnswer ? { label: 'Skip the question', run: skip } : undefined}>
        {only.choices.map((choice, index) => (
          <Choice key={choice} mark={letter(index)} choice={choice} disabled={!canAnswer} onPress={() => answer({ [only.id]: [choice] })} />
        ))}
        <Words tone="secondary">{only.choices.length === 0 ? 'Answer in the chat below' : 'Or answer in the chat below'}</Words>
        {!canAnswer && <Reconnecting />}
      </Card>
    )
  }

  const answers = questionAnswers(prompt, picked, typed)
  return (
    <Card title={prompt.questions.length === 1 ? `${name} has a question` : `${name} has some questions`} symbol="questionmark.bubble">
      {prompt.questions.map((question) => {
        const chosen = picked[question.id] ?? []
        const pick = (choice: string) => {
          const isOff = chosen.includes(choice)
          setPicked({ ...picked, [question.id]: isOff ? chosen.filter((other) => other !== choice) : question.allowsMultiple ? [...chosen, choice] : [choice] })
          if (!isOff && !question.allowsMultiple) setTyped({ ...typed, [question.id]: '' })
        }
        return (
          <View key={question.id} style={styles.question}>
            <Words>{question.text}</Words>
            {question.choices.map((choice, index) => (
              <Choice key={choice} mark={letter(index)} choice={choice} isOn={chosen.includes(choice)} isOneOfMany={question.allowsMultiple} disabled={!canAnswer} onPress={() => pick(choice)} />
            ))}
            <Field label={question.choices.length === 0 ? 'Your answer' : 'Or type your own answer'} value={typed[question.id] ?? ''} onChangeText={(text) => setTyped({ ...typed, [question.id]: text })} autoCapitalize="sentences" autoCorrect multiline />
          </View>
        )
      })}
      <Side>
        <Button title="Skip" fills disabled={!canAnswer} onPress={skip} />
        <Button title="Send" fills prominent disabled={!canAnswer || !isComplete(prompt, answers)} onPress={() => answer(answers)} />
      </Side>
      {!canAnswer && <Reconnecting />}
    </Card>
  )
}

function Choice({ mark, choice, isOn = false, isOneOfMany = false, disabled, onPress }: { mark: string; choice: string; isOn?: boolean; isOneOfMany?: boolean; disabled: boolean; onPress: () => void }) {
  const theme = useTheme()
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole={isOneOfMany ? 'checkbox' : 'button'} accessibilityState={isOneOfMany ? { checked: isOn, disabled } : { selected: isOn, disabled }} style={({ pressed }) => [styles.choice, { backgroundColor: pressed ? theme.selection : theme.pane, borderColor: isOn ? theme.ink : theme.border, opacity: disabled ? 0.5 : 1 }]}>
      <View style={[styles.mark, { borderColor: isOn ? theme.ink : theme.border, backgroundColor: isOn ? theme.ink : theme.pane }]}>
        <Text style={{ fontSize: 13, fontWeight: '600', color: isOn ? theme.pane : theme.secondary }} accessible={false}>
          {mark}
        </Text>
      </View>
      <Text style={{ flexShrink: 1, color: theme.ink, fontSize: 16, lineHeight: 21 }}>{choice}</Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  question: { gap: 10 },
  choice: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 11, borderWidth: 1, borderRadius: 16, borderCurve: 'continuous', paddingHorizontal: 12, paddingVertical: 9 },
  mark: { width: 26, height: 26, borderRadius: 13, borderWidth: 1, alignItems: 'center', justifyContent: 'center' }
})
