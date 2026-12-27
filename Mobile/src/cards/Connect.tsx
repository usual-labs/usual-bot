/**
 * A Bot asking to connect apps. Each app's sign-in page opens over the chat, and Hermes moves its
 * row on when the app says you're done; the reply waits until each is connected or skipped.
 */
import * as WebBrowser from 'expo-web-browser'
import { useEffect, useRef } from 'react'
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native'
import { appList, connectNote, connectStatus, connectTitle } from '@/features/thread/cards/cardWords'
import type { ConnectionTarget } from '@/model/apps/connectionTarget'
import type { ChatThread } from '@/model/chat/ChatThread'
import { type ConnectionCard, connectionOffer, isList } from '@/model/chat/connectionRequest'
import { safeWords, watch } from '@/model/watch/watch'
import { Button } from '../Controls'
import { Symbol } from '../Symbol'
import { useTheme } from '../theme'
import { Card, Reconnecting, Words } from './Card'

/** Nothing ever comes back to this address: the page ends on the app's own "done", and Hermes says how it went. */
const unused = 'usualbot-unused://done'

export function Connect({ card, thread, name }: { card: ConnectionCard; thread: ChatThread; name: string }) {
  const theme = useTheme()
  const { request } = card
  const canAnswer = thread.isAttached
  /** The app whose page is up. */
  const signingIn = useRef<string | null>(null)
  const connected = request.targets.filter((target) => target.state === 'connected').map((target) => target.name)
  useEffect(() => {
    if (signingIn.current === null || !connected.includes(signingIn.current)) return
    signingIn.current = null
    WebBrowser.dismissAuthSession()
  }, [connected])

  const connect = async (target: ConnectionTarget) => {
    const url = thread.connect(target)
    if (!url) return
    signingIn.current = target.name
    watch('connect.page', { app: target.kind })
    await WebBrowser.openAuthSessionAsync(url, unused).catch((error: unknown) => watch('problem.connect', { words: safeWords(error) }))
    signingIn.current = null
  }

  return (
    <Card title={connectTitle(card, name)} symbol="link">
      {isList(request) ? (
        <>
          {request.suggested && request.suggested.length > 0 && <Words>Suggested: {appList.format(request.suggested)}</Words>}
          <Words tone="secondary">Connect them on {name}’s Apps page, then choose Done.</Words>
        </>
      ) : (
        <>
          <View style={[styles.apps, { backgroundColor: theme.pane, borderColor: theme.border }]}>
            {request.targets.map((target, index) => (
              <View key={target.name}>
                {index > 0 && <View style={[styles.line, { backgroundColor: theme.border }]} />}
                <App target={target} isOpened={card.opened.includes(target.name)} isBusy={card.busy.includes(target.name)} canAnswer={canAnswer} connect={() => void connect(target)} retry={() => thread.retryConnection(target)} />
              </View>
            ))}
          </View>
          <Words tone="secondary">{connectNote(card, name)}</Words>
        </>
      )}
      {!canAnswer && <Reconnecting />}
      {card.problem ? <Words tone="danger">{card.problem}</Words> : null}
      {isList(request) ? <Button title="Done" prominent disabled={!canAnswer} onPress={() => thread.finishConnecting()} /> : <Button title="Not now" disabled={!canAnswer} hint={`${name} goes on without these apps`} onPress={() => thread.skipConnection()} />}
    </Card>
  )
}

function App({ target, isOpened, isBusy, canAnswer, connect, retry }: { target: ConnectionTarget; isOpened: boolean; isBusy: boolean; canAnswer: boolean; connect: () => void; retry: () => void }) {
  const theme = useTheme()
  const { kind } = connectionOffer(target)
  const line = connectStatus(target, isOpened)
  return (
    <View style={styles.app}>
      <View style={[styles.letter, { backgroundColor: theme.selection }]} accessible={false}>
        <Text style={{ color: theme.ink, fontSize: 15, fontWeight: '600' }}>{target.title.slice(0, 1)}</Text>
      </View>
      <View style={styles.words}>
        <Text style={{ color: theme.ink, fontSize: 16, fontWeight: '500' }}>{target.title}</Text>
        {line && <Words tone={target.state === 'failed' || target.state === 'expired' ? 'danger' : 'secondary'}>{line}</Words>}
      </View>
      {isBusy || kind === 'preparing' ? (
        <ActivityIndicator accessibilityLabel={isBusy ? 'Sending' : 'Working'} />
      ) : kind === 'signIn' || kind === 'approve' ? (
        <Button title={isOpened && kind === 'signIn' ? 'Open Again' : 'Connect'} prominent={!isOpened || kind === 'approve'} disabled={!canAnswer} onPress={connect} />
      ) : kind === 'retry' ? (
        <Button title="Try Again" disabled={!canAnswer} onPress={retry} />
      ) : (
        target.state === 'connected' && <Symbol name="checkmark.circle.fill" size={22} color={theme.online} />
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  apps: { borderWidth: 1, borderRadius: 16, borderCurve: 'continuous', overflow: 'hidden' },
  line: { height: StyleSheet.hairlineWidth, marginLeft: 54 },
  app: { flexDirection: 'row', alignItems: 'center', gap: 11, padding: 11 },
  letter: { width: 32, height: 32, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  words: { flex: 1, gap: 1 }
})
