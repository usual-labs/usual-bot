/** Everything a chat waits on you for, at its end. */
import { View } from 'react-native'
import { type LostTurn, lostTurnNote, lostTurnTitle } from '@/model/chat/lostTurn'
import { useModel } from '@/model/observable'
import { usePlace } from '../chat/place'
import { Button } from '../Controls'
import { Approval } from './Approval'
import { Card, Words } from './Card'
import { Connect } from './Connect'
import { Question } from './Question'
import { Secret, Vault } from './Secrets'

export { Failure } from './Failure'

export function Cards() {
  const { thread, contact } = usePlace()
  useModel(thread)
  if (!thread) return null
  const { name } = contact
  return (
    <View>
      {/* Not waiting on you, as the rest are: it holds up only what's queued. */}
      {thread.lostTurns.map((turn) => (
        <Lost key={turn.id} turn={turn} disabled={!thread.canSend && !thread.isDemo} onDiscard={() => void thread.discardLostTurn(turn)} />
      ))}
      {thread.approvals.map((approval) => (
        <Approval key={approval.id} approval={approval} name={name} disabled={!thread.answersGo} onAnswer={(choice) => thread.answerApproval(approval, choice)} />
      ))}
      {thread.questions.map((prompt) => (
        <Question key={prompt.id} prompt={prompt} thread={thread} name={name} />
      ))}
      {thread.secrets.map((prompt) => (
        <Secret key={prompt.id} prompt={prompt} thread={thread} name={name} />
      ))}
      {thread.vaultPrompts.map((prompt) => (
        <Vault key={prompt.id} prompt={prompt} thread={thread} name={name} />
      ))}
      {thread.connection && <Connect card={thread.connection} thread={thread} name={name} />}
    </View>
  )
}

/** A turn the gateway lost when it stopped partway through it. */
function Lost({ turn, disabled, onDiscard }: { turn: LostTurn; disabled: boolean; onDiscard: () => void }) {
  const text = turn.text.trim()
  return (
    <Card title={lostTurnTitle} symbol="clock.arrow.circlepath" isCalm>
      {text !== '' && <Words lines={3}>“{text}”</Words>}
      <Words tone="secondary">{lostTurnNote}</Words>
      <Button title="Discard" prominent disabled={disabled} hint="Lets what’s waiting go. It isn’t asked again." onPress={onDiscard} />
      {disabled && <Words tone="secondary">Not connected to the gateway.</Words>}
    </Card>
  )
}
