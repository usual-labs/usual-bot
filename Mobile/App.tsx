import { NavigationContainer, DarkTheme, DefaultTheme } from '@react-navigation/native'
import { createNativeStackNavigator } from '@react-navigation/native-stack'
import { StatusBar } from 'expo-status-bar'
import { useCallback, useEffect, useState } from 'react'
import { StyleSheet, Text, useColorScheme, View } from 'react-native'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { KeyboardProvider } from 'react-native-keyboard-controller'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import type { AppModel } from '@/model/AppModel'
import { AppProvider, useApp } from '@/model/react'
import { runningApp, startDemo, stopApp } from './src/brain'
import { ChatList } from './src/ChatList'
import { ChatScreen } from './src/ChatScreen'
import { Connect } from './src/Connect'
import { Button } from './src/Controls'
import { NotificationTest } from './src/NotificationTest'
import { noteTouch } from './src/phone/idle'
import type { Screens } from './src/screens'
import { useTheme } from './src/theme'

const Stack = createNativeStackNavigator<Screens>()

/** `app` is for tests, which look inside it. */
export default function App({ app: given }: { app?: AppModel }) {
  const [app, setApp] = useState<AppModel | null>(given ?? null)
  const [problem, setProblem] = useState<string | null>(null)
  const theme = useTheme()

  const start = useCallback(() => {
    setProblem(null)
    runningApp().then(setApp, (error: unknown) => setProblem(error instanceof Error ? error.message : String(error)))
  }, [])
  useEffect(() => {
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
          <StatusBar style="auto" />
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
  const base = useColorScheme() === 'dark' ? DarkTheme : DefaultTheme
  if (app.showsConnect) return <Connect key={app.connect?.gatewayId ?? 'new'} onDemo={() => onDemo(true)} />
  return (
    // Another gateway is other chats: start at its list.
    <NavigationContainer key={app.active?.id} theme={{ ...base, colors: { ...base.colors, background: theme.pane, text: theme.ink, primary: theme.ink } }}>
      <Stack.Navigator screenOptions={{ headerTransparent: true, headerShadowVisible: false }}>
        <Stack.Screen name="Chats" options={{ title: 'Chats' }}>
          {(props) => <ChatList {...props} onDemo={onDemo} />}
        </Stack.Screen>
        {/* Going back is a swipe from the edge: anywhere else, it replies to a message. */}
        <Stack.Screen name="Chat" component={ChatScreen} options={({ route }) => ({ title: route.params.name, headerBackButtonDisplayMode: 'minimal', fullScreenGestureEnabled: false })} />
        <Stack.Screen name="NotificationTest" component={NotificationTest} options={{ title: 'Notification Test', headerBackButtonDisplayMode: 'minimal' }} />
      </Stack.Navigator>
    </NavigationContainer>
  )
}

const styles = StyleSheet.create({
  app: { flex: 1 },
  problem: { flex: 1, justifyContent: 'center', gap: 16, padding: 32 }
})
