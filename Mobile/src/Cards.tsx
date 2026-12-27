/** What a chat waits on you for, as cards at its end. The words and answers are the web's (`cardWords.ts`). */
import { useState } from 'react'
import { ActionSheetIOS, Pressable, StyleSheet, Text, View } from 'react-native'
import { type Answers, approvalExplanation, approvalTitles, isComplete, isWider, questionAnswers, secretTitle } from '@/features/thread/cards/cardWords'
import { approvalHeading, plainDescription } from '@/model/chat/approvalWords'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { ApprovalPrompt, ClarifyPrompt, SecretPrompt } from '@/model/chat/prompts'
import { failureHint, failureTitle, type TurnFailure } from '@/model/chat/turnFailure'
import { Button, Card, Field } from './Controls'
import { type Theme, useTheme } from './theme'

export function Cards({ thread, name }: { thread: ChatThread; name: string }) {
  const elsewhere = thread.vaultPrompts.length > 0 || thread.connection !== null || thread.computerAsk !== null
  return (
    <>
      {thread.approvals.map((approval) => (
        <Approval key={approval.id} approval={approval} thread={thread} name={name} />
      ))}
      {thread.questions.map((prompt) => (
        <Question key={prompt.id} prompt={prompt} thread={thread} name={name} />
      ))}
      {thread.secrets.map((prompt) => (
        <Secret key={prompt.id} prompt={prompt} thread={thread} name={name} />
      ))}
      {elsewhere && (
        <Card title={`${name} needs you`}>
          <Words>The trial can’t show what it asks for. Open this chat in Usual Bot to answer.</Words>
        </Card>
      )}
    </>
  )
}

function Approval({ approval, thread, name }: { approval: ApprovalPrompt; thread: ChatThread; name: string }) {
  const theme = useTheme()
  const kind = approval.kind ?? 'command'
  const [showsCommand, setShowsCommand] = useState(kind !== 'command')
  const wider = approval.choices.filter(isWider)
  const more = () =>
    ActionSheetIOS.showActionSheetWithOptions(
      { options: [...wider.map((choice) => approvalTitles[choice]), 'Cancel'], cancelButtonIndex: wider.length, message: wider.map((choice) => `${approvalTitles[choice]}: ${approvalExplanation(choice, kind, name)}`).join('\n\n') },
      (index) => {
        const choice = wider[index]
        if (choice) thread.answerApproval(approval, choice)
      }
    )
  return (
    <Card title={approvalHeading(approval, name)}>
      <Words>{plainDescription({ kind, command: approval.command, description: approval.description })}</Words>
      {showsCommand && <Code theme={theme}>{approval.command}</Code>}
      {kind === 'command' && (
        <Pressable onPress={() => setShowsCommand(!showsCommand)} accessibilityRole="button" hitSlop={10}>
          <Text style={{ color: theme.secondary, fontSize: 14 }}>{showsCommand ? 'Hide Command' : 'Show Command'}</Text>
        </Pressable>
      )}
      <View style={styles.answers}>
        <Button title={approvalTitles.deny} fills disabled={!thread.answersGo} hint={approvalExplanation('deny', kind, name)} onPress={() => thread.answerApproval(approval, 'deny')} />
        {approval.choices.includes('once') && <Button title={approvalTitles.once} fills prominent disabled={!thread.answersGo} hint={approvalExplanation('once', kind, name)} onPress={() => thread.answerApproval(approval, 'once')} />}
      </View>
      {wider.length > 0 && <Button title="More" disabled={!thread.answersGo} hint="Allows more than this once" onPress={more} />}
      {!thread.answersGo && <Words>Reconnecting to the gateway. You can answer once it’s back.</Words>}
    </Card>
  )
}

function Question({ prompt, thread, name }: { prompt: ClarifyPrompt; thread: ChatThread; name: string }) {
  const theme = useTheme()
  const [picked, setPicked] = useState<Answers>({})
  const [typed, setTyped] = useState<Record<string, string>>({})
  // One question with one answer: a tap answers it, and so does the message box.
  const atOnce = thread.questionTheBoxAnswers?.id === prompt.id
  const answers = questionAnswers(prompt, picked, typed)
  return (
    <Card title={prompt.questions.length === 1 ? `${name} has a question` : `${name} has some questions`}>
      {prompt.questions.map((question) => {
        const chosen = picked[question.id] ?? []
        const pick = (choice: string) => {
          if (atOnce) return thread.answerQuestion(prompt, { [question.id]: [choice] })
          const next = chosen.includes(choice) ? chosen.filter((item) => item !== choice) : question.allowsMultiple ? [...chosen, choice] : [choice]
          setPicked({ ...picked, [question.id]: next })
        }
        return (
          <View key={question.id} style={styles.question}>
            <Words>{question.text}</Words>
            {question.choices.map((choice) => (
              <Pressable
                key={choice}
                onPress={() => pick(choice)}
                disabled={!thread.answersGo}
                accessibilityRole={question.allowsMultiple ? 'checkbox' : 'button'}
                accessibilityState={{ selected: chosen.includes(choice) }}
                style={({ pressed }) => [styles.choice, { backgroundColor: pressed ? theme.bubble : theme.pane, borderColor: chosen.includes(choice) ? theme.ink : theme.border }]}
              >
                <Text style={{ color: theme.ink, fontSize: 16 }}>{choice}</Text>
              </Pressable>
            ))}
            {!atOnce && <Field label={question.choices.length === 0 ? 'Your answer' : 'Or type your own answer'} value={typed[question.id] ?? ''} onChangeText={(text) => setTyped({ ...typed, [question.id]: text })} />}
          </View>
        )
      })}
      {atOnce && <Text style={{ color: theme.secondary, fontSize: 14 }}>Or answer in the chat below</Text>}
      <View style={styles.answers}>
        <Button title="Skip" fills disabled={!thread.answersGo} onPress={() => thread.skipQuestion(prompt)} />
        {!atOnce && <Button title="Send" fills prominent disabled={!thread.answersGo || !isComplete(prompt, answers)} onPress={() => thread.answerQuestion(prompt, answers)} />}
      </View>
    </Card>
  )
}

function Secret({ prompt, thread, name }: { prompt: SecretPrompt; thread: ChatThread; name: string }) {
  const theme = useTheme()
  const [value, setValue] = useState('')
  const asked = prompt.prompt
  const about = asked.kind === 'secret' ? asked.message : null
  const code = asked.kind === 'secret' ? asked.name : asked.command
  return (
    <Card title={secretTitle(prompt, name)}>
      {about ? <Words>{about}</Words> : null}
      {code ? <Code theme={theme}>{code}</Code> : null}
      {thread.isLinkUnencrypted && <Words>This gateway’s address isn’t encrypted: others on the network could read what you type.</Words>}
      <Field label={asked.kind === 'secret' ? 'Secret' : 'Password'} value={value} onChangeText={setValue} secureTextEntry textContentType="none" autoComplete="off" />
      <View style={styles.answers}>
        <Button title="Skip" fills disabled={!thread.answersGo} onPress={() => thread.skipSecret(prompt)} />
        <Button title="Send" fills prominent disabled={!thread.answersGo || value === ''} onPress={() => thread.answerSecret(prompt, value)} />
      </View>
    </Card>
  )
}

/** A turn that ended without a whole reply: what happened, and Try Again where that can work. */
export function Failure({ failure, thread, name }: { failure: TurnFailure; thread: ChatThread; name: string }) {
  if (failure.reason.kind === 'stopped') return <Button title="Carry On" disabled={!thread.canSend} onPress={() => thread.carryOn()} />
  const title = failureTitle(failure) ?? `${name} couldn’t reply.`
  const hint = failureHint(failure, false)
  return (
    <Card title={title}>
      {failure.detail !== null && failure.detail !== title && <Words>{failure.detail}</Words>}
      {hint ? <Words>{hint}</Words> : null}
      <Button title="Try Again" prominent disabled={thread.tryAgainUnavailable !== null} onPress={() => void thread.tryAgainAfterFailure()} />
    </Card>
  )
}

function Words({ children }: { children: string }) {
  const theme = useTheme()
  return <Text style={{ color: theme.ink, fontSize: 16, lineHeight: 22 }}>{children}</Text>
}

function Code({ children, theme }: { children: string; theme: Theme }) {
  return (
    <Text selectable style={[styles.code, { color: theme.ink, backgroundColor: theme.codeFill, borderColor: theme.border }]}>
      {children}
    </Text>
  )
}

const styles = StyleSheet.create({
  answers: { flexDirection: 'row', gap: 10 },
  question: { gap: 10 },
  choice: { minHeight: 44, borderWidth: 1, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 10, justifyContent: 'center' },
  code: { fontFamily: 'Menlo', fontSize: 13, lineHeight: 18, borderWidth: 1, borderRadius: 12, padding: 12, overflow: 'hidden' }
})
