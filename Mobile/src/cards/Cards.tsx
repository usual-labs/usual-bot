/** Everything a chat waits on you for, at its end. */
import { View } from 'react-native'
import { useModel } from '@/model/observable'
import { usePlace } from '../chat/place'
import { Approval } from './Approval'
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
