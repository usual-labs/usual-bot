/** A turn that ended without a whole reply: what happened in plain words, Hermes's own under it, the one thing to do about it, and its code. */
import * as Clipboard from 'expo-clipboard'
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native'
import { announce } from '@/components/announce'
import { reportProblem } from '@/features/report/reportRequests'
import type { ChatThread } from '@/model/chat/ChatThread'
import { type FailureAction, failureAction, failureErrorCode, failureHint, failureTitle, limitTime, type TurnFailure } from '@/model/chat/turnFailure'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { modelSetup } from '@/model/setup/modelSetup'
import { Button } from '../Controls'
import { Quiet } from '../chat/Start'
import { usePlace } from '../chat/place'
import { openSheet } from '../kit/pages'
import { ModelPage } from '../profile/ModelPage'
import { modelsPage } from '../settings/ModelsPage'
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
  const { gateway, thread, contact } = usePlace()
  useModel(thread)
  const setup = useModel(modelSetup(gateway))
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
  const opensModels = action !== null && setsUp(action, contact) && setup.phase.kind !== 'unsupported'
  const hint = failureHint(failure, page !== null || opensModels)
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
        action && <Action action={action} thread={thread} contact={contact} gateway={gateway} page={page} opensModels={opensModels} />
      )}
      {code && <Code code={code} />}
    </Card>
  )
}

function CarryOn({ thread, name, prominent = false }: { thread: ChatThread; name: string; prominent?: boolean }) {
  return <Button title="Carry On" prominent={prominent} disabled={!thread.canSend || thread.state.isRunning} hint={`Asks ${name} to go on from where the reply stopped`} onPress={() => thread.carryOn()} />
}

/** What's put right where Hermes's models are set up. A sign-in is shared with Bots made here; another Bot's key is its own copy. */
const setsUp = ({ kind }: FailureAction, contact: Contact) => kind === 'signInAgain' || kind === 'setUpModel' || (kind === 'updateKey' && contact.id === 'default')
const setUpTitles: Partial<Record<FailureAction['kind'], string>> = { signInAgain: 'Sign In Again', updateKey: 'Update Key', setUpModel: 'Set Up Model' }

function Action({ action, thread, contact, gateway, page, opensModels }: { action: FailureAction; thread: ChatThread; contact: Contact; gateway: GatewayModel; page: string | null; opensModels: boolean }) {
  // Models are set up whatever state the chat is in.
  const unavailable = opensModels ? null : thread.failureActionUnavailable
  const disabled = unavailable !== null
  const tryAgain = <Button title="Try Again" prominent disabled={disabled} onPress={() => void thread.tryAgainAfterFailure()} />
  const button = () => {
    if (opensModels) return <Button title={setUpTitles[action.kind]!} prominent hint="Opens what powers Hermes" onPress={() => openSheet(modelsPage(gateway))} />
    switch (action.kind) {
      case 'switchModel':
        return <Button title="Switch Model" prominent disabled={disabled} hint="Shows the models this chat can use" onPress={() => openSheet({ title: 'Model', name: 'model', render: (close) => <ModelPage gateway={gateway} id={contact.id} thread={thread} close={close} /> })} />
      case 'signInAgain':
      case 'updateKey':
        return page === null ? tryAgain : <Button title={setUpTitles[action.kind]!} prominent disabled={disabled} hint="Opens Hermes’s settings on your gateway in Safari" onPress={() => void Linking.openURL(page)} />
      case 'openBilling':
        return <Button title="Add Credit" prominent hint="Opens the provider’s billing page in Safari" onPress={() => void Linking.openURL(action.url)} />
      case 'tryAgainAt':
        return <Button title="Continue When the Limit Resets" prominent disabled={disabled} hint={`Sends your message again at ${limitTime(action.date)}`} onPress={() => thread.tryAgainAt(action.date)} />
      case 'carryOn':
        return <CarryOn thread={thread} name={contact.name} prominent />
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

/** To copy, or to report. */
function Code({ code }: { code: string }) {
  const theme = useTheme()
  return (
    <View style={styles.codes}>
      <Pressable onPress={() => void Clipboard.setStringAsync(code).then(() => announce('Copied'))} accessibilityRole="button" accessibilityLabel={`Error code ${code}`} accessibilityHint="Copies it" hitSlop={8} style={styles.code}>
        <Text style={{ fontFamily: 'Menlo', fontSize: 13, color: theme.secondary }}>{code}</Text>
        <Text style={{ fontSize: 14, color: theme.ink }}>Copy</Text>
      </Pressable>
      <Pressable onPress={() => reportProblem()} accessibilityRole="button" hitSlop={8}>
        <Text style={{ fontSize: 14, color: theme.ink }}>Report a Problem…</Text>
      </Pressable>
    </View>
  )
}

const styles = StyleSheet.create({
  stopped: { alignItems: 'center', gap: 6 },
  waits: { flex: 1, justifyContent: 'center' },
  codes: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 20, rowGap: 8 },
  code: { flexDirection: 'row', alignItems: 'center', gap: 12 }
})
