import { useHeaderHeight } from '@react-navigation/elements'
import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, StyleSheet, Text, TextInput, View } from 'react-native'
import { KeyboardStickyView } from 'react-native-keyboard-controller'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useModel } from '@/model/observable'
import { useActiveGateway, useApp } from '@/model/react'
import type { BotScreen } from '@/model/screen/botScreen'
import { Keysym, keysymFor } from '@/model/screen/keysym'
import { safeWords, watch } from '@/model/watch/watch'
import { Button } from '../Controls'
import { type Page, PageView } from '../PageView'
import { page as screenPage } from '../pages/made/screen'
import { native as tailnet } from '../../modules/tailnet'
import type { Screens } from '../screens'
import { useTheme } from '../theme'
import { ScreenPageSocket } from './screenPage'
import { phoneHub } from './ways'

/** A Bot's computer, live: watch it, pinch to look closer, or take over and use it with your fingers. */
export function ComputerScreen({ route }: NativeStackScreenProps<Screens, 'Computer'>) {
  const app = useApp()
  const gateway = useActiveGateway()
  const contact = gateway?.contact(route.params.id)
  if (!gateway || !contact) return null
  return <Computer screen={phoneHub(app).screen(gateway, contact)} name={contact.name} isOnline={gateway.isDemo || gateway.onlineLink !== null} />
}

function Computer({ screen: given, name, isOnline }: { screen: BotScreen; name: string; isOnline: boolean }) {
  const theme = useTheme()
  const header = useHeaderHeight()
  const insets = useSafeAreaInsets()
  const screen = useModel(given)
  const [types, setTypes] = useState(false)
  const send = useRef<((code: string) => void) | null>(null)
  const { status, connection, control, socket } = screen
  const isMine = control === 'you'

  useEffect(() => {
    if (!isOnline) return
    void screen.refresh().then(() => {
      if (screen.status?.running && (screen.connection.kind === 'idle' || screen.connection.kind === 'failed')) screen.connect()
    })
  }, [screen, isOnline])
  useEffect(
    () => () => {
      screen.disconnect()
      void tailnet?.proxyPages(false)
    },
    [screen]
  )
  useEffect(() => {
    watch('screen.state', { now: connection.kind, control })
    if (connection.kind === 'failed') watch('problem.screen', { words: connection.message })
    if (control !== 'you') setTypes(false)
  }, [connection, control])

  const who = isMine ? 'You’re in control' : control === 'someoneElse' ? 'Someone else is in control' : `${name} is in control`
  const lines = [!isOnline && 'Offline. The screen may be out of date until the gateway is back.', screen.notice, screen.lease?.holder === 'human' && screen.lease.reason && `${name} asked: ${screen.lease.reason}`, isMine && screen.isUnencrypted && 'This gateway’s connection isn’t encrypted, so others on your network could see what you type.', screen.problem].filter((line) => typeof line === 'string')
  const words = [styles.words, { color: theme.secondary }]
  return (
    <View style={[styles.screen, { backgroundColor: theme.pane, paddingTop: header }]}>
      <View style={styles.bar}>
        <Text style={{ flex: 1, color: isMine ? theme.danger : theme.secondary, fontSize: 15, fontWeight: '600' }}>{who}</Text>
        {status?.running && !screen.isDemo && isMine && <Button title={types ? 'Hide Keyboard' : 'Keyboard'} onPress={() => setTypes(!types)} />}
        {status?.running &&
          !screen.isDemo &&
          (isMine ? (
            <Button title="Hand Back" disabled={screen.isBusy || !isOnline} onPress={() => void screen.handBack()} hint={`Gives control back to ${name}`} />
          ) : (
            <Button title="Take Over" prominent disabled={screen.isBusy || !isOnline || connection.kind !== 'live'} onPress={() => void screen.takeOver()} hint={`${name} waits until you hand it back`} />
          ))}
      </View>
      {lines.map((line) => (
        <Text key={line} style={words}>
          {line}
        </Text>
      ))}
      <View style={[styles.stage, isMine && { borderColor: theme.danger }]}>
        {socket instanceof ScreenPageSocket && <Drawn key={socketKey(socket)} screen={screen} socket={socket} isMine={isMine} send={send} label={isMine ? `${name}’s computer. You’re in control.` : `${name}’s computer`} />}
        {screen.isDemo && (
          <View style={styles.over}>
            <Text style={styles.light}>On your own gateway, {name}’s screen shows here.</Text>
          </View>
        )}
        {connection.kind !== 'live' && (
          <View style={styles.over}>
            {connection.kind === 'failed' ? (
              <>
                <Text style={styles.light}>{connection.message}</Text>
                <Button title="Try Again" disabled={!isOnline} onPress={() => screen.connect()} />
              </>
            ) : status && !status.running ? (
              <>
                <Text style={styles.light}>{status.blocker ?? 'The computer is off.'}</Text>
                <Button title="Turn On" disabled={screen.isBusy || status.blocker !== null || !isOnline} onPress={() => void screen.start()} />
              </>
            ) : connection.kind === 'idle' && status ? (
              <Button title="Watch" disabled={!isOnline} onPress={() => screen.connect()} />
            ) : (
              <ActivityIndicator color="#ffffff" />
            )}
          </View>
        )}
      </View>
      <View style={{ height: insets.bottom }} />
      {types && isMine && <Keys press={(keysym) => send.current?.(`usual.key(${keysym});true`)} bottom={insets.bottom} />}
    </View>
  )
}

const keys = new WeakMap<ScreenPageSocket, number>()
let made = 0
/** A new page for each connection. */
function socketKey(socket: ScreenPageSocket): number {
  let key = keys.get(socket)
  if (key === undefined) keys.set(socket, (key = ++made))
  return key
}

function Drawn({ screen, socket, isMine, send, label }: { screen: BotScreen; socket: ScreenPageSocket; isMine: boolean; send: { current: ((code: string) => void) | null }; label: string }) {
  const view = useRef<Page>(null)
  const [place, setPlace] = useState<{ address: string; origin: string } | null>(null)
  const isReady = useRef(false)
  const mine = useRef(isMine)
  useEffect(() => {
    void socket.place.then(setPlace, (error: unknown) => {
      watch('problem.screen', { words: safeWords(error) })
      socket.closed(4502, 'gateway unreachable')
    })
    const run = (code: string) => view.current?.injectJavaScript(code)
    socket.runInPage = run
    send.current = run
    return () => {
      socket.runInPage = null
      send.current = null
    }
  }, [socket, send])
  useEffect(() => {
    mine.current = isMine
    if (isReady.current) view.current?.injectJavaScript(`usual.control(${isMine});true`)
  }, [isMine])

  const received = (text: string) => {
    const { type, ...body } = JSON.parse(text) as { type: string; ms?: number; code?: number; reason?: string; words?: string } & Record<string, number>
    if (type === 'ready') {
      isReady.current = true
      view.current?.injectJavaScript(`usual.open(${JSON.stringify(place!.address)}, ${mine.current});true`)
    } else if (type === 'opened') {
      watch('screen.opened', { ms: body.ms ?? 0 })
      socket.opened()
    } else if (type === 'connected') {
      watch('screen.live', { ms: body.ms ?? 0 })
      screen.streamStarted()
    } else if (type === 'refused') screen.streamRefused(body.reason ?? '')
    else if (type === 'closed') socket.closed(body.code ?? 1006, body.reason ?? '')
    else if (type === 'pictures') watch('screen.pictures', body)
    else if (type === 'broke') watch('problem.screen_page', { words: safeWords(body.words) })
  }
  if (!place) return null
  return (
    <PageView
      ref={view}
      source={{ html: screenPage, baseUrl: place.origin }}
      originWhitelist={['*']}
      onMessage={(event) => received(event.nativeEvent.data)}
      onContentProcessDidTerminate={() => {
        watch('problem.screen_died')
        socket.closed(1006, '')
      }}
      // A finger in control is the computer's, not the page's.
      scrollEnabled={!isMine}
      bounces={false}
      hideKeyboardAccessoryView
      accessibilityLabel={label}
      style={styles.page}
    />
  )
}

/** Always this in the field, so there's something for Backspace to take. */
const filler = '\u200b'
const named: Array<[string, number]> = [
  ['esc', Keysym.escape],
  ['tab', Keysym.tab],
  ['←', Keysym.left],
  ['↓', Keysym.down],
  ['↑', Keysym.up],
  ['→', Keysym.right]
]

/** The phone's keyboard for the Bot's computer: each key goes to it. */
function Keys({ press, bottom }: { press: (keysym: number) => void; bottom: number }) {
  const theme = useTheme()
  const [count, setCount] = useState(0)
  return (
    <KeyboardStickyView style={styles.keys} offset={{ closed: 0, opened: bottom }}>
      <View style={[styles.keyRow, { backgroundColor: theme.floating, paddingBottom: 8 + bottom }]}>
        {named.map(([title, keysym]) => (
          <Text key={title} onPress={() => press(keysym)} accessibilityRole="button" style={[styles.key, { color: theme.ink, borderColor: theme.border }]}>
            {title}
          </Text>
        ))}
        <TextInput
          autoFocus
          value={filler}
          key="typing"
          accessibilityLabel="Type on the computer"
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          smartInsertDelete={false}
          submitBehavior="submit"
          onSubmitEditing={() => press(Keysym.returnKey)}
          onChangeText={() => setCount(count + 1)}
          onKeyPress={({ nativeEvent: { key } }) => {
            if (key === 'Enter') return
            if (key === 'Backspace') return press(Keysym.backspace)
            for (const character of key) {
              const keysym = character === filler ? null : keysymFor(character)
              if (keysym !== null) press(keysym)
            }
          }}
          style={[styles.typing, { color: theme.ink, borderColor: theme.border }]}
        />
      </View>
    </KeyboardStickyView>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 8 },
  words: { fontSize: 13, lineHeight: 18, paddingHorizontal: 16, paddingBottom: 6 },
  stage: { flex: 1, backgroundColor: '#101010', borderWidth: 2, borderColor: 'transparent' },
  page: { flex: 1, backgroundColor: '#101010' },
  over: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 32 },
  light: { color: '#f0f0f0', fontSize: 16, lineHeight: 22, textAlign: 'center' },
  keys: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  keyRow: { flexDirection: 'row', alignItems: 'center', gap: 6, padding: 8 },
  key: { minWidth: 34, textAlign: 'center', fontSize: 15, borderWidth: 1, borderRadius: 8, paddingVertical: 8, paddingHorizontal: 6 },
  typing: { flex: 1, minHeight: 36, borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, fontSize: 16 }
})
