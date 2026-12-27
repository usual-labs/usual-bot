import { NavigationContainer, DarkTheme, DefaultTheme } from '@react-navigation/native'
import { createNativeStackNavigator } from '@react-navigation/native-stack'
import { StatusBar } from 'expo-status-bar'
import { useState } from 'react'
import { useColorScheme } from 'react-native'
import { KeyboardProvider } from 'react-native-keyboard-controller'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import type { AppModel } from '@/model/AppModel'
import { AppProvider } from '@/model/react'
import { startBrain } from './src/brain'
import { ChatList } from './src/ChatList'
import { ChatScreen } from './src/ChatScreen'
import type { Screens } from './src/screens'
import { useTheme } from './src/theme'

const Stack = createNativeStackNavigator<Screens>()

/** `app` is for tests, which look inside it. */
export default function App({ app: given }: { app?: AppModel }) {
  const [app] = useState(() => given ?? startBrain())
  const theme = useTheme()
  const base = useColorScheme() === 'dark' ? DarkTheme : DefaultTheme
  return (
    <SafeAreaProvider>
      <KeyboardProvider>
        <AppProvider app={app}>
          <NavigationContainer theme={{ ...base, colors: { ...base.colors, background: theme.pane, text: theme.ink, primary: theme.ink } }}>
            <StatusBar style="auto" />
            <Stack.Navigator screenOptions={{ headerTransparent: true, headerShadowVisible: false }}>
              <Stack.Screen name="Chats" component={ChatList} options={{ title: 'Chats' }} />
              <Stack.Screen name="Chat" component={ChatScreen} options={({ route }) => ({ title: route.params.name, headerBackButtonDisplayMode: 'minimal' })} />
            </Stack.Navigator>
          </NavigationContainer>
        </AppProvider>
      </KeyboardProvider>
    </SafeAreaProvider>
  )
}
