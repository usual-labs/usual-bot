/** A turn that ended without a whole reply: what happened in plain words, Hermes's own under it, the one thing to do about it, and its code. */
import * as Clipboard from 'expo-clipboard'
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native'
import { announce } from '@/components/announce'
import type { ChatThread } from '@/model/chat/ChatThread'
import { type FailureAction, failureAction, failureErrorCode, failureHint, failureTitle, limitTime, type TurnFailure } from '@/model/chat/turnFailure'
import { useModel } from '@/model/observable'
import { Button } from '../Controls'
import { Quiet } from '../chat/Start'
import { usePlace } from '../chat/place'
import { useTheme } from '../theme'
import { Card, Side, Words } from './Card'

const symbols: Record<TurnFailure['reason']['kind'], string> = {
  signIn: 'person.crop.circle.badge.exclamationmark',
  billing: 'creditcard',
  limit: 'clock',
  model: 'cpu',
  noModel: 'cpu',
  cutOff: 'text.quote',
  stopped: 'text.quote',
  other: 'exclamationmark.triangle'
}

export function Failure({ failure }: { failure: TurnFailure }) {
  const { thread, contact } = usePlace()
  useModel(thread)
  if (!thread) return null
  if (failure.reason.kind === 'stopped') {
    return (
      <View style={styles.stopped}>
        <Quiet>Stopped</Quiet>
        <CarryOn thread={thread} name={contact.name} />
      </View>
    )
  }
  const title = failureTitle(failure) ?? `${contact.name} couldn’t reply.`
  const page = thread.hermesPage(failure)
  const action = failureAction(failure)
  const hint = failureHint(failure, page !== null)
  const code = failureErrorCode(failure)
  return (
    <Card title={title} symbol={symbols[failure.reason.kind]} dismiss={{ label: 'Dismiss', run: () => thread.dismissFailure() }}>
      {failure.detail !== null && failure.detail !== title && (
        <Words tone="secondary" lines={12}>
          {failure.detail}
        </Words>
      )}
      {hint && <Words>{hint}</Words>}
      {thread.retryAt !== null ? (
        <Side>
          <View style={styles.waits}>
            <Words tone="secondary">Trying again at {limitTime(thread.retryAt)}</Words>
          </View>
          <Button title="Cancel" hint="Doesn’t try again by itself" onPress={() => thread.cancelRetryAtReset()} />
        </Side>
      ) : (
        action && <Action action={action} thread={thread} name={contact.name} page={page} />
      )}
      {code && <Code code={code} />}
    </Card>
  )
}

function CarryOn({ thread, name, prominent = false }: { thread: ChatThread; name: string; prominent?: boolean }) {
  return <Button title="Carry On" prominent={prominent} disabled={!thread.canSend || thread.state.isRunning} hint={`Asks ${name} to go on from where the reply stopped`} onPress={() => thread.carryOn()} />
}

function Action({ action, thread, name, page }: { action: FailureAction; thread: ChatThread; name: string; page: string | null }) {
  const unavailable = thread.failureActionUnavailable
  const disabled = unavailable !== null
  const tryAgain = <Button title="Try Again" prominent disabled={disabled} onPress={() => void thread.tryAgainAfterFailure()} />
  const button = () => {
    switch (action.kind) {
      case 'signInAgain':
      case 'updateKey':
        return page === null ? tryAgain : <Button title={action.kind === 'signInAgain' ? 'Sign In Again' : 'Update Key'} prominent disabled={disabled} hint="Opens Hermes’s settings on your gateway in Safari" onPress={() => void Linking.openURL(page)} />
      case 'openBilling':
        return <Button title="Add Credit" prominent hint="Opens the provider’s billing page in Safari" onPress={() => void Linking.openURL(action.url)} />
      case 'tryAgainAt':
        return <Button title="Continue When the Limit Resets" prominent disabled={disabled} hint={`Sends your message again at ${limitTime(action.date)}`} onPress={() => thread.tryAgainAt(action.date)} />
      case 'carryOn':
        return <CarryOn thread={thread} name={name} prominent />
      default:
        return tryAgain
    }
  }
  return (
    <>
      {button()}
      {unavailable !== null && action.kind !== 'openBilling' && <Words tone="secondary">{unavailable}</Words>}
    </>
  )
}

/** To copy, for a report. */
function Code({ code }: { code: string }) {
  const theme = useTheme()
  return (
    <Pressable onPress={() => void Clipboard.setStringAsync(code).then(() => announce('Copied'))} accessibilityRole="button" accessibilityLabel={`Error code ${code}`} accessibilityHint="Copies it" hitSlop={8} style={styles.code}>
      <Text style={{ fontFamily: 'Menlo', fontSize: 13, color: theme.secondary }}>{code}</Text>
      <Text style={{ fontSize: 14, color: theme.ink }}>Copy</Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  stopped: { alignItems: 'center', gap: 6 },
  waits: { flex: 1, justifyContent: 'center' },
  code: { flexDirection: 'row', alignItems: 'center', gap: 12, alignSelf: 'flex-start' }
})
