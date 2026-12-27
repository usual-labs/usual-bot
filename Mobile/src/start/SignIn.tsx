/** Signing in to a gateway: its username and password, or its own page for the providers that have one. */
import { useEffect, useState } from 'react'
import { Linking } from 'react-native'
import type { GatewaySummary, SignInProvider } from '@shared/api'
import { gatewayName } from '@/features/sidebar/GatewayStatusButton'
import { displayAddress } from '@/gateway/errors'
import { useApp } from '@/model/react'
import { watch } from '@/model/watch/watch'
import { Button } from '../Controls'
import { TryAgain } from '../kit/more'
import { openSheet } from '../kit/pages'
import { Busy, Group, Note, PageScroll, TextRow } from '../kit/rows'
import { api } from '../phone/api'
import { TailscaleGroup } from '../settings/PrivacyPage'
import { Buttons, Fine, Heading, ProblemGroup, useWork } from './parts'
import { signInWebPage } from './signInWeb'

export function SignIn({ gateway, notice, onSignedIn, onAnother }: { gateway: GatewaySummary; /** Why it asks again. */ notice?: string | null; onSignedIn?: () => void; onAnother?: () => void }) {
  const app = useApp()
  const [providers, setProviders] = useState<SignInProvider[] | null>(null)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  /** The gateway's page, open in Safari: where it ended comes back by hand. */
  const [inSafari, setInSafari] = useState<string | null>(null)
  const [ended, setEnded] = useState('')
  const asking = useWork(gateway)
  const { isBusy, problem, run } = useWork(gateway)

  const askHow = () => asking.run('providers', async () => setProviders(await api.providers(gateway.id)))
  useEffect(() => void askHow(), [])

  const done = async () => {
    onSignedIn?.()
    await app.reload()
  }
  const withPassword = providers?.find((provider) => provider.password)
  const canSignIn = !isBusy && username !== '' && password !== ''
  const signIn = () =>
    canSignIn &&
    void run('password', async () => {
      await api.signIn(gateway.id, { provider: withPassword?.name, username, password })
      setPassword('')
      await done()
    })
  const finish = (url: string) =>
    run('browser_end', async () => {
      await api.finishBrowserSignIn(gateway.id, url)
      setInSafari(null)
      await done()
    })
  const browse = (provider: SignInProvider) =>
    run('browser', async () => {
      const { url } = await api.startBrowserSignIn(gateway.id, provider.name)
      setInSafari(null)
      setEnded('')
      const useSafari = () => {
        watch('connect.safari')
        setInSafari(url)
        void Linking.openURL(url)
      }
      openSheet(signInWebPage({ url, address: gateway.address, onEnd: (to) => void finish(to), onSafari: useSafari }))
    })

  const name = gatewayName(gateway)
  const host = displayAddress(gateway.address)
  return (
    <PageScroll>
      <Heading title={`Sign in to ${name}`} line={host === name ? undefined : host} showsMark />
      {notice && (
        <Group>
          <Note tone="needsYou">{notice}</Note>
        </Group>
      )}
      <TailscaleGroup />
      <ProblemGroup problem={asking.problem}>
        <TryAgain run={askHow} />
      </ProblemGroup>
      {(asking.isBusy || (isBusy && !withPassword)) && (
        <Group>
          <Busy label={asking.isBusy ? 'Asking the gateway how to sign in…' : 'Signing in…'} />
        </Group>
      )}
      {inSafari !== null ? (
        <>
          <Group title="Finish in Safari" footer="Paste it here within two minutes.">
            <Note>The gateway’s page ends on a 127.0.0.1 address that doesn’t load. Copy that whole address from Safari.</Note>
            <TextRow label="The address it ended on" isHidden value={ended} onChangeText={setEnded} placeholder="http://127.0.0.1:53682/callback?code=…" keyboardType="url" returnKeyType="go" onSubmitEditing={() => ended.trim() !== '' && void finish(ended)} />
          </Group>
          <ProblemGroup problem={problem} />
          <Buttons>
            <Button title={isBusy ? 'Signing in…' : 'Finish Signing In'} prominent disabled={isBusy || ended.trim() === ''} onPress={() => void finish(ended)} />
            <Button title="Open Safari Again" disabled={isBusy} onPress={() => void Linking.openURL(inSafari)} />
            <Button title="Sign In Another Way" disabled={isBusy} onPress={() => setInSafari(null)} />
          </Buttons>
        </>
      ) : (
        <>
          {withPassword && (
            <Group>
              <TextRow label="Username" isHidden placeholder="Username" value={username} onChangeText={setUsername} textContentType="username" autoComplete="username" returnKeyType="next" />
              <TextRow label="Password" isHidden placeholder="Password" value={password} onChangeText={setPassword} textContentType="password" autoComplete="current-password" secureTextEntry returnKeyType="go" onSubmitEditing={signIn} />
            </Group>
          )}
          <ProblemGroup problem={problem} />
          <Buttons>
            {withPassword && <Button title={isBusy ? 'Signing in…' : 'Sign In'} prominent disabled={!canSignIn} onPress={signIn} />}
            {providers
              ?.filter((provider) => !provider.password)
              .map((provider) => <Button key={provider.name} title={`Sign In with ${provider.label ?? provider.name}`} prominent={!withPassword} disabled={isBusy} onPress={() => void browse(provider)} hint="Opens the gateway’s own page" />)}
          </Buttons>
        </>
      )}
      <Buttons>
        {onAnother && <Button title="Use Another Gateway" disabled={isBusy} onPress={onAnother} />}
        {app.returnGatewayId !== null && <Button title="Cancel" disabled={isBusy} onPress={() => app.cancelAddingGateway()} />}
      </Buttons>
      <Fine>Your sign-in stays in this iPhone’s Keychain.</Fine>
    </PageScroll>
  )
}
