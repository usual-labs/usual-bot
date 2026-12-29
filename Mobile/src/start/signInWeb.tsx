/**
 * The gateway's own sign-in page. It ends on an address of this phone's where nothing listens, which
 * iOS's sign-in sheet can't hand over, so a web view shows it and catches that address. Google
 * turns a web view away: Safari does it then, and you bring the address back.
 */
import { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, StyleSheet, View } from 'react-native'
import { REDIRECT } from '@server/gateway'
import { watch } from '@/model/watch/watch'
import { native as tailnet } from '../../modules/tailnet'
import { confirm } from '../kit/dialogs'
import { BarButton, type Page, useBar } from '../kit/pages'
import { Group, Note, PageScroll } from '../kit/rows'
import { PageView } from '../PageView'
import { goesThrough } from '../phone/tailnet'
import { useTheme } from '../theme'

interface SignInPage {
  url: string
  /** The gateway's, for whether built-in Tailscale has to carry it. */
  address: string
  onEnd: (url: string) => void
  onSafari: () => void
}

export const signInWebPage = (page: SignInPage): Page => ({ title: 'Sign In', name: 'sign_in_web', options: { headerTransparent: false }, render: (close) => <SignInWeb {...page} close={close} /> })

/** Whether the page ended: with a code, or the gateway's reason in its place. */
export const isSignInEnd = (url: string) => url.startsWith(`${REDIRECT}?`)

const isGoogle = (url: string) => url.startsWith('https://accounts.google.com/')

async function explainGoogle(isProxied: boolean, onSafari: () => void) {
  const vpn = isProxied ? ' Safari reaches your gateway only with the Tailscale app on.' : ''
  if (await confirm({ title: 'Sign In with Google in Safari', message: `Google doesn’t sign you in inside apps. In Safari it ends on an address that doesn’t load: copy it and paste it here.${vpn}`, action: 'Open Safari' })) onSafari()
}

function SignInWeb({ url, address, onEnd, onSafari, close }: SignInPage & { close: () => void }) {
  const theme = useTheme()
  // iOS lets only the shared store's pages through a proxy; otherwise nothing of the page is kept.
  const isProxied = goesThrough(address)
  const [isReady, setReady] = useState(!isProxied)
  const [problem, setProblem] = useState<string | null>(null)
  const hasEnded = useRef(false)
  useBar({
    headerRight: () => (
      <BarButton
        symbol="safari"
        label="Use Safari Instead"
        onPress={() => {
          close()
          onSafari()
        }}
      />
    )
  })
  useEffect(() => {
    if (!isProxied) return
    tailnet?.proxyPages(true).then(
      () => setReady(true),
      () => setProblem('Built-in Tailscale isn’t ready. Close this and try again.')
    )
    return () => void tailnet?.proxyPages(false).catch(() => undefined)
  }, [isProxied])

  if (problem !== null) {
    return (
      <PageScroll>
        <Group>
          <Note tone="danger">{problem}</Note>
        </Group>
      </PageScroll>
    )
  }
  const wait = (
    <View style={[StyleSheet.absoluteFill, styles.wait, { backgroundColor: theme.window }]}>
      <ActivityIndicator accessibilityLabel="Opening the sign-in page" />
    </View>
  )
  if (!isReady) return wait
  return (
    <PageView
      source={{ uri: url }}
      incognito={!isProxied}
      startInLoadingState
      renderLoading={() => wait}
      onShouldStartLoadWithRequest={(request) => {
        const isEnd = isSignInEnd(request.url)
        // A page may have a Google button in a frame of its own, which is fine.
        if (!isEnd && !(isGoogle(request.url) && request.isTopFrame !== false)) return true
        if (!hasEnded.current) {
          hasEnded.current = true
          close()
          if (isEnd) onEnd(request.url)
          else void explainGoogle(isProxied, onSafari)
        }
        return false
      }}
      onError={({ nativeEvent }) => {
        // Stopping at the last address counts as one.
        if (hasEnded.current) return
        watch('problem.sign_in_page', { code: nativeEvent.code })
        setProblem('The sign-in page didn’t open. Check your connection, then try again.')
      }}
      style={{ backgroundColor: theme.window }}
    />
  )
}

const styles = StyleSheet.create({ wait: { alignItems: 'center', justifyContent: 'center' } })
