import { useEffect, useRef } from 'react'
import { AccessibilityInfo, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useModel } from '@/model/observable'
import { watch } from '@/model/watch/watch'
import { PlainButton } from '../Controls'
import { page } from '../pages/made/live'
import { type Page, PageView } from '../PageView'
import { useTheme } from '../theme'
import { type Call, calls } from './current'
import type { PageCall } from './pageCall'

/** What a call needs whatever is on screen: GPT-Live's hidden page, and a way back to its chat. */
export function CallHost({ isShown, onOpen }: { /** Its chat is on screen, with the call in the message box. */ isShown: (call: Call) => boolean; onOpen: (call: Call) => void }) {
  const { current, pages } = useModel(calls)
  const theme = useTheme()
  const insets = useSafeAreaInsets()
  return (
    <>
      {pages.map((page) => (
        <LivePage key={page.id} call={page} />
      ))}
      {current && !isShown(current) && (
        <PlainButton onPress={() => onOpen(current)} accessibilityRole="button" style={[styles.back, { bottom: insets.bottom + 84, backgroundColor: theme.call }]}>
          <Text style={styles.words}>On a call with {current.bot}. Tap to go back to it</Text>
        </PlainButton>
      )}
    </>
  )
}

function LivePage({ call }: { call: PageCall }) {
  const view = useRef<Page>(null)
  const { needsPage } = useModel(call)
  useEffect(() => {
    call.runInPage = (code) => view.current?.injectJavaScript(code)
    return () => {
      call.runInPage = null
    }
  }, [call])
  if (!needsPage) return null
  return (
    // On screen, if only a dot: iOS plays and records only for a web view that is.
    <View style={styles.page} pointerEvents="none" accessibilityElementsHidden>
      <PageView
        ref={view}
        // A secure address, so the page may have the microphone. Nothing is loaded from it.
        source={{ html: page, baseUrl: 'https://call.usualbot.invalid/' }}
        originWhitelist={['*']}
        allowsInlineMediaPlayback
        mediaPlaybackRequiresUserAction={false}
        mediaCapturePermissionGrantType="grant"
        onLoadEnd={() => call.pageLoaded()}
        onMessage={(event) => call.received(event.nativeEvent.data)}
        onContentProcessDidTerminate={() => call.pageDied()}
        onError={() => {
          watch('problem.live_load')
          AccessibilityInfo.announceForAccessibility('The call couldn’t start.')
        }}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  page: { position: 'absolute', width: 1, height: 1, left: 0, bottom: 0, opacity: 0.01 },
  back: { position: 'absolute', left: 16, right: 16, minHeight: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  words: { color: '#ffffff', fontSize: 15, fontWeight: '600' }
})
