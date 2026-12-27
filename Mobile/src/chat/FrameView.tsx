import { type Ref, useImperativeHandle, useMemo, useRef } from 'react'
import { Linking, type StyleProp, type ViewStyle } from 'react-native'
import { uuid } from '@/gateway/json'
import { widgetThemeCSS } from '@shared/widgetFrame'
import { type Page, PageView } from '../PageView'
import { darkTheme, type Theme } from '../theme'
import { framePage, inScript } from './framePage'

export interface FrameHandle {
  say: (message: unknown) => void
}

export function themeCSS(theme: Theme): string {
  return widgetThemeCSS({ dark: theme === darkTheme, foreground: theme.ink, mutedForeground: theme.secondary, accent: theme.newLine, border: theme.border, card: theme.codeFill, fontSize: 17 })
}

/** One of the web's sandboxed frames, running in a message. `init` is what it's handed first, with the port it answers on. */
export function FrameView({ html, policy, sandbox, init, hear, scrolls = false, style, label, ref }: { html: string; policy: string; sandbox: string; init: unknown; hear: (message: unknown) => void; scrolls?: boolean; style?: StyleProp<ViewStyle>; label: string; ref?: Ref<FrameHandle> }) {
  const page = useRef<Page>(null)
  const token = useRef(uuid())
  const source = useMemo(() => ({ html: framePage({ html, policy, sandbox, token: token.current }), baseUrl: 'about:blank' }), [html, policy, sandbox])
  useImperativeHandle(ref, () => ({ say: (message) => page.current?.injectJavaScript(`window.say(${inScript(message)});true`) }), [])
  return (
    <PageView
      ref={page}
      source={source}
      originWhitelist={['about:*', 'https://*', 'data:*', 'blob:*']}
      onShouldStartLoadWithRequest={({ url, isTopFrame }) => {
        // The page never leaves; a link in it opens in the browser.
        if (!isTopFrame || url.startsWith('about:')) return true
        if (/^https?:/.test(url)) void Linking.openURL(url)
        return false
      }}
      onMessage={({ nativeEvent }) => {
        let said: { token?: string; message?: { type?: string } }
        try {
          said = JSON.parse(nativeEvent.data) as typeof said
        } catch {
          return
        }
        if (said?.token !== token.current) return
        if (said.message?.type === 'here') page.current?.injectJavaScript(`window.begin(${inScript(init)});true`)
        else hear(said.message)
      }}
      scrollEnabled={scrolls}
      bounces={false}
      allowsInlineMediaPlayback
      mediaPlaybackRequiresUserAction
      setSupportMultipleWindows={false}
      incognito
      accessibilityLabel={label}
      style={[{ backgroundColor: 'transparent' }, style]}
    />
  )
}
