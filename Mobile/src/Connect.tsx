/**
 * Connecting: the Welcome with no gateway kept, else a gateway's address and signing in, or the one
 * whose sign-in ended. Its screens are a stack of their own: the app's belong to a gateway.
 */
import { DarkTheme, DefaultTheme, NavigationContainer } from '@react-navigation/native'
import { createNativeStackNavigator } from '@react-navigation/native-stack'
import { useColorScheme } from 'react-native'
import type { GatewaySummary } from '@shared/api'
import { useApp } from '@/model/react'
import { watch } from '@/model/watch/watch'
import './help/requests'
import { PageScreen, type PageScreens, SheetScreen, usePages } from './kit/pages'
import { navigation } from './navigation'
import { useAccepted } from './start/accepted'
import { addressPage, FindHermes } from './start/FindHermes'
import { SignIn } from './start/SignIn'
import { Welcome } from './start/Welcome'
import { useTheme } from './theme'

const Stack = createNativeStackNavigator<PageScreens & { Start: undefined }>()

export function Connect({ onDemo }: { onDemo: () => void }) {
  const app = useApp()
  const theme = useTheme()
  const base = useColorScheme() === 'dark' ? DarkTheme : DefaultTheme
  return (
    <NavigationContainer
      ref={navigation as never}
      onReady={() => watch('connect.shown', { gateways: app.gateways.length, ended: app.connect?.gatewayId != null, adding: app.returnGatewayId !== null })}
      theme={{ ...base, colors: { ...base.colors, background: theme.window, text: theme.ink, primary: theme.ink } }}
    >
      <Stack.Navigator screenOptions={{ title: '', headerTransparent: true, headerShadowVisible: false, headerBackButtonDisplayMode: 'minimal' }}>
        <Stack.Screen name="Start">{() => <Start onDemo={onDemo} />}</Stack.Screen>
        <Stack.Screen name="Page" component={PageScreen} />
        <Stack.Screen name="Sheet" component={SheetScreen} options={({ route }) => ({ headerShown: false, presentation: 'formSheet', sheetAllowedDetents: route.params.fits ? 'fitToContents' : [1], sheetGrabberVisible: route.params.fits, contentStyle: { backgroundColor: theme.window } })} />
      </Stack.Navigator>
    </NavigationContainer>
  )
}

function Start({ onDemo }: { onDemo: () => void }) {
  const app = useApp()
  const ended = app.gateways.find((gateway) => gateway.id === app.connect?.gatewayId)
  if (ended) return <SignInAgain gateway={ended} onDemo={onDemo} />
  if (app.gateways.length === 0 && app.returnGatewayId === null) return <Welcome onDemo={onDemo} />
  return <FindHermes reason="hermes" onDemo={onDemo} />
}

function SignInAgain({ gateway, onDemo }: { gateway: GatewaySummary; onDemo: () => void }) {
  const app = useApp()
  const { push } = usePages()
  const another = () => push(addressPage('hermes', onDemo))
  useAccepted(another)
  return <SignIn gateway={gateway} notice={app.connect?.problem} onAnother={another} />
}
