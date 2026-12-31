import { type Ref, useImperativeHandle, useMemo, useRef, useState } from 'react'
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

interface FrameViewProps {
  html: string
  policy: string
  sandbox: string
  /** What it's handed first, with the port it answers on. */
  init: unknown
  /** It's about to be handed that, the first time or again. */
  begins?: () => void
  hear: (message: unknown) => void
  /** The only sites a frame may go to, for a page that mustn't carry what it knows elsewhere. Without it, any. */
  sites?: readonly string[]
  scrolls?: boolean
  style?: StyleProp<ViewStyle>
  label: string
  ref?: Ref<FrameHandle>
}

/** One of the web's sandboxed frames, running in a message or on a screen of its own. */
export function FrameView({ html, policy, sandbox, init, begins, hear, sites, scrolls = false, style, label, ref }: FrameViewProps) {
  const page = useRef<Page>(null)
  const token = useRef(uuid())
  const [starts, setStarts] = useState(0)
  const stays = sites !== undefined
  const source = useMemo(() => ({ html: framePage({ html, policy, sandbox, token: token.current, stays }), baseUrl: 'about:blank' }), [html, policy, sandbox, stays])
  useImperativeHandle(ref, () => ({ say: (message) => page.current?.injectJavaScript(`window.say(${inScript(message)});true`) }), [])
  return (
    <PageView
      key={starts}
      ref={page}
      source={source}
      originWhitelist={['about:*', 'https://*', 'data:*', 'blob:*']}
      onShouldStartLoadWithRequest={({ url, isTopFrame }) => {
        // The page never leaves; a link in it opens in the browser.
        if (url.startsWith('about:')) return true
        if (!isTopFrame) return sites === undefined || sites.includes(/^https:\/\/([^/:?#]+)/.exec(url)?.[1] ?? '')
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
        if (said.message?.type !== 'here') return hear(said.message)
        begins?.()
        page.current?.injectJavaScript(`window.begin(${inScript(init)});true`)
      }}
      // iOS stops a page to save memory, most often with the app away. What's left is blank, so it starts again.
      onContentProcessDidTerminate={() => setStarts((count) => count + 1)}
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
