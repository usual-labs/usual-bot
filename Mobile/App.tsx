import { NavigationContainer, DarkTheme, DefaultTheme } from '@react-navigation/native'
import { createNativeStackNavigator } from '@react-navigation/native-stack'
import { useCallback, useEffect, useState } from 'react'
import { StyleSheet, Text, useColorScheme, View } from 'react-native'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { KeyboardProvider } from 'react-native-keyboard-controller'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import type { AppModel } from '@/model/AppModel'
import { AppProvider, useApp } from '@/model/react'
import { watch } from '@/model/watch/watch'
import { runningApp, startDemo, stopApp } from './src/brain'
import { CallHost } from './src/call/CallHost'
import { ChatList } from './src/list/ChatList'
import { Boundary } from './src/kit/Boundary'
import { PageScreen, SheetScreen, softEdges } from './src/kit/pages'
import { ChatScreen } from './src/ChatScreen'
import { Connect } from './src/Connect'
import { Button } from './src/Controls'
import { FileScreen, fileTitle } from './src/FileScreen'
import { PictureScreen } from './src/files/PictureScreen'
import { NotificationTest } from './src/NotificationTest'
import { followChatRequests, hearLinks, openChatOf } from './src/links'
import { MovingScreen } from './src/moving/MovingScreen'
import { chatOnScreen, navigation, screensReady } from './src/navigation'
import { crashReports } from './src/outside/crashReports'
import { noteTouch } from './src/phone/idle'
import { BrowserScreen } from './src/screen/BrowserScreen'
import { ComputerScreen } from './src/screen/ComputerScreen'
import type { Screens } from './src/screens'
import { useTheme } from './src/theme'
import { look, lookAsked } from './src/trials/look'
import { TrialBar } from './src/trials/TrialBar'
import { TrialsScreen } from './src/trials/TrialsScreen'
import { UpdateScreen } from './src/UpdateScreen'

const Stack = createNativeStackNavigator<Screens>()

/** `app` is for tests, which look inside it. */
export default function App({ app: given }: { app?: AppModel }) {
  const [app, setApp] = useState<AppModel | null>(given ?? null)
  const [problem, setProblem] = useState<string | null>(null)
  const theme = useTheme()

  const start = useCallback(() => {
    setProblem(null)
    const open = async () => {
      const asked = await lookAsked()
      if (!asked) return runningApp()
      const demo = startDemo()
      look(demo, asked)
      return demo
    }
    open().then(setApp, (error: unknown) => setProblem(error instanceof Error ? error.message : String(error)))
  }, [])
  useEffect(() => {
    crashReports.opening()
    if (!given) start()
  }, [given, start])
  const showDemo = async (shows: boolean) => {
    if (shows) await stopApp()
    else app?.stop()
    setApp(shows ? startDemo() : null)
    if (!shows) start()
  }

  return (
    <GestureHandlerRootView style={styles.app}>
      <SafeAreaProvider>
        <KeyboardProvider>
          <View
            style={[styles.app, { backgroundColor: theme.pane }]}
            onStartShouldSetResponderCapture={() => {
              noteTouch()
              return false
            }}
          >
            {app ? (
              <AppProvider app={app}>
                <Main onDemo={(shows) => void showDemo(shows)} />
              </AppProvider>
            ) : (
              problem !== null && (
                <View style={styles.problem}>
                  <Text style={{ color: theme.ink, fontSize: 16, textAlign: 'center' }}>{problem}</Text>
                  <Button title="Try Again" onPress={start} />
                </View>
              )
            )}
          </View>
        </KeyboardProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  )
}

function Main({ onDemo }: { onDemo: (shows: boolean) => void }) {
  const app = useApp()
  const theme = useTheme()
  const isDark = useColorScheme() === 'dark'
  const base = isDark ? DarkTheme : DefaultTheme
  const [onScreen, setOnScreen] = useState<{ name: string; chat: string | null }>({ name: 'Chats', chat: null })
  useEffect(() => crashReports.opened(), [])
  useEffect(() => followChatRequests(app), [app])
  useEffect(() => (app.isDemo ? undefined : hearLinks(app)), [app])
  // Whatever is on screen: a call goes on while you change gateways.
  const call = <CallHost isShown={({ gatewayId, chat }) => gatewayId === app.active?.id && chat === onScreen.chat} onOpen={({ gatewayId, chat, bot }) => openChatOf(app, gatewayId, chat, bot)} />
  const screens = app.showsConnect ? (
    <Connect key={app.connect?.gatewayId ?? 'new'} onDemo={() => onDemo(true)} />
  ) : (
    // Another gateway is other chats: start at its list.
    <NavigationContainer
      key={app.active?.id}
      ref={navigation}
      onReady={screensReady}
      onStateChange={() => {
        const name = navigation.getCurrentRoute()?.name ?? 'none'
        watch('screen.shown', { name })
        setOnScreen({ name, chat: chatOnScreen() })
      }}
      theme={{ ...base, colors: { ...base.colors, background: theme.pane, text: theme.ink, primary: theme.ink } }}
    >
      {/* iOS goes by the phone's own look for the clock, not by the one chosen in Settings. */}
      <Stack.Navigator screenOptions={{ headerTransparent: true, headerShadowVisible: false, scrollEdgeEffects: softEdges, statusBarStyle: isDark ? 'light' : 'dark' }} screenLayout={({ children }) => <Boundary what="page">{children}</Boundary>}>
        <Stack.Screen name="Chats" options={{ title: 'Chats' }}>
          {(props) => <ChatList {...props} onDemo={onDemo} />}
        </Stack.Screen>
        {/* Going back is a swipe from the edge: anywhere else, it replies to a message. */}
        <Stack.Screen name="Chat" component={ChatScreen} options={({ route }) => ({ title: route.params.name, headerBackButtonDisplayMode: 'minimal', fullScreenGestureEnabled: false })} />
        <Stack.Screen name="File" component={FileScreen} options={({ route }) => ({ title: fileTitle(route.params), headerBackButtonDisplayMode: 'minimal' })} />
        <Stack.Screen name="Pictures" component={PictureScreen} options={{ title: '', presentation: 'fullScreenModal', statusBarStyle: 'light' }} />
        <Stack.Screen name="Computer" component={ComputerScreen} options={({ route }) => ({ title: `${route.params.name}’s Computer`, headerBackButtonDisplayMode: 'minimal', gestureEnabled: false })} />
        <Stack.Screen name="Browser" component={BrowserScreen} options={({ route }) => ({ title: `${route.params.name}’s Browser`, headerBackButtonDisplayMode: 'minimal' })} />
        <Stack.Screen name="Page" component={PageScreen as never} options={{ title: '', headerBackButtonDisplayMode: 'minimal' }} />
        <Stack.Screen name="Sheet" component={SheetScreen as never} options={({ route }) => ({ headerShown: false, presentation: route.params.isFull ? 'fullScreenModal' : 'formSheet', sheetAllowedDetents: route.params.fits ? 'fitToContents' : [1], sheetGrabberVisible: route.params.fits, contentStyle: { backgroundColor: theme.window } })} />
        <Stack.Screen name="Trials" component={TrialsScreen} options={{ title: 'Trials', headerBackButtonDisplayMode: 'minimal' }} />
        <Stack.Screen name="Moving" component={MovingScreen} options={{ title: 'Moving Over', headerBackButtonDisplayMode: 'minimal' }} />
        <Stack.Screen name="Update" component={UpdateScreen} options={{ headerShown: false, presentation: 'fullScreenModal', animation: 'fade', gestureEnabled: false }} />
        <Stack.Screen name="NotificationTest" component={NotificationTest} options={{ title: 'Notification Test', headerBackButtonDisplayMode: 'minimal' }} />
      </Stack.Navigator>
      {onScreen.name !== 'Trials' && <TrialBar onOpen={() => navigation.navigate('Trials')} />}
    </NavigationContainer>
  )
  return (
    <>
      <Boundary what="page">{screens}</Boundary>
      <Boundary what="call">{call}</Boundary>
    </>
  )
}

const styles = StyleSheet.create({
  app: { flex: 1 },
  problem: { flex: 1, justifyContent: 'center', gap: 16, padding: 32 }
})
