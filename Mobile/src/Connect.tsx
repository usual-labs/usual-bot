import { useEffect, useState } from 'react'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { GatewaySummary, SignInProvider } from '@shared/api'
import { describeError } from '@/gateway/errors'
import { useApp } from '@/model/react'
import { Button, Field } from './Controls'
import { api } from './phone/api'
import { TailscaleSwitch } from './TailscaleScreen'
import { useTheme } from './theme'

/** The gateway's address, then its username and password, as the web's `ConnectView`. */
export function Connect({ onDemo }: { onDemo: () => void }) {
  const app = useApp()
  const theme = useTheme()
  const insets = useSafeAreaInsets()
  const ended = app.gateways.find((gateway) => gateway.id === app.connect?.gatewayId)
  const [gateway, setGateway] = useState<GatewaySummary | undefined>(ended ?? app.gateways.find((item) => !item.signedIn))
  const [providers, setProviders] = useState<SignInProvider[] | null>(null)
  const [address, setAddress] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState(app.connect?.problem ?? null)

  useEffect(() => {
    if (!gateway) return
    let left = false
    api.providers(gateway.id).then(
      (list) => !left && setProviders(list),
      (error: unknown) => !left && setProblem(describeError(error, gateway))
    )
    return () => {
      left = true
    }
  }, [gateway])

  const run = async (work: () => Promise<void>) => {
    setBusy(true)
    setProblem(null)
    try {
      await work()
    } catch (error) {
      setProblem(describeError(error, gateway))
    } finally {
      setBusy(false)
    }
  }
  const find = () => run(async () => setGateway(await api.addGateway({ address })))
  const provider = providers?.find((item) => item.password)
  const signIn = () =>
    run(async () => {
      if (!gateway) return
      await api.signIn(gateway.id, { provider: provider?.name, username, password })
      setPassword('')
      await app.reload()
    })
  const another = () =>
    run(async () => {
      if (gateway) await api.removeGateway(gateway.id)
      setGateway(undefined)
      setProviders(null)
      await app.reload()
    })

  return (
    <ScrollView style={{ backgroundColor: theme.window }} contentContainerStyle={[styles.page, { paddingTop: insets.top + 72, paddingBottom: insets.bottom + 24 }]} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
      <Text style={[styles.title, { color: theme.ink }]} accessibilityRole="header">
        {app.returnGatewayId && !ended ? 'Add a Gateway' : 'Connect to Hermes'}
      </Text>
      <Text style={[styles.words, { color: theme.secondary }]}>This is the React Native trial, beside your real Usual Bot. It works with your real Bots: what you send here is sent.</Text>
      <TailscaleSwitch />
      {!gateway ? (
        <View style={styles.form}>
          <Field label="Gateway address" value={address} onChangeText={setAddress} keyboardType="url" textContentType="URL" returnKeyType="go" onSubmitEditing={find} />
          <Text style={[styles.note, { color: theme.secondary }]}>The same address as in Usual Bot › Settings, such as 100.101.102.103:9119.</Text>
          <Button title={busy ? 'Looking…' : 'Continue'} prominent disabled={busy || address.trim() === ''} onPress={find} />
        </View>
      ) : (
        <View style={styles.form}>
          <Text style={[styles.note, { color: theme.secondary }]}>{gateway.address}</Text>
          {providers !== null && !provider ? (
            <Text style={[styles.note, { color: theme.ink }]}>This gateway signs in through a web page, which the trial can’t do. It needs one with a username and password.</Text>
          ) : (
            <>
              <Field label="Username" value={username} onChangeText={setUsername} textContentType="username" autoComplete="username" />
              <Field label="Password" value={password} onChangeText={setPassword} textContentType="password" autoComplete="current-password" secureTextEntry returnKeyType="go" onSubmitEditing={signIn} />
              <Button title={busy ? 'Signing in…' : 'Sign In'} prominent disabled={busy || username === '' || password === ''} onPress={signIn} />
            </>
          )}
          {!ended && <Button title="Use Another Gateway" disabled={busy} onPress={another} />}
        </View>
      )}
      {problem !== null && (
        <Text style={[styles.note, { color: theme.danger }]} accessibilityRole="alert">
          {problem}
        </Text>
      )}
      {app.returnGatewayId ? <Button title="Cancel" disabled={busy} onPress={() => app.cancelAddingGateway()} /> : <Button title="Look at the Demo" disabled={busy} onPress={onDemo} />}
      <Text style={[styles.note, { color: theme.secondary, textAlign: 'center' }]}>Your sign-in stays in this iPhone’s Keychain. Usual Bot isn’t affiliated with Nous Research.</Text>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  page: { paddingHorizontal: 24, gap: 16 },
  title: { fontSize: 28, fontWeight: '700' },
  words: { fontSize: 16, lineHeight: 22 },
  form: { gap: 12, paddingTop: 8 },
  note: { fontSize: 14, lineHeight: 19 }
})
