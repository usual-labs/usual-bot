/** A long paste, to read and change before it goes, or to put back in the message as text. */
import { useEffect, useRef, useState } from 'react'
import { StyleSheet, TextInput } from 'react-native'
import { useHeaderHeight } from '@react-navigation/elements'
import { useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller'
import Animated, { useAnimatedStyle } from 'react-native-reanimated'
import { BarButton, openSheet, useBar } from '../kit/pages'
import { useTheme } from '../theme'

export function openPaste(text: string, { save, putBack }: { save: (text: string) => void; putBack: (text: string) => void }) {
  openSheet({ title: 'Pasted Text', name: 'pasted_text', render: (close) => <PasteSheet text={text} save={save} putBack={putBack} close={close} /> })
}

function PasteSheet({ text: given, save, putBack, close }: { text: string; save: (text: string) => void; putBack: (text: string) => void; close: () => void }) {
  const [text, setText] = useState(given)
  const latest = useRef({ text, isGone: false })
  latest.current.text = text
  useBar({
    headerRight: () => (
      <BarButton
        title="Put Back"
        label="Put Back in the Message"
        onPress={() => {
          latest.current.isGone = true
          putBack(latest.current.text)
          close()
        }}
      />
    )
  })
  useEffect(() => {
    const now = latest.current
    // However it's closed, what you changed is kept.
    return () => {
      if (!now.isGone && now.text !== given) save(now.text)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return <WritingPage text={text} onChange={setText} label="Pasted text" />
}

/** A page that's all text field, down to the keyboard. */
export function WritingPage({ text, onChange, label, isFocused = false, size = 16 }: { text: string; onChange: (text: string) => void; label: string; isFocused?: boolean; size?: number }) {
  const theme = useTheme()
  const bar = useHeaderHeight()
  const { height } = useReanimatedKeyboardAnimation()
  const over = useAnimatedStyle(() => ({ paddingBottom: Math.max(16, -height.value) }))
  return (
    <Animated.View style={[styles.page, { backgroundColor: theme.pane, paddingTop: bar }, over]}>
      <TextInput value={text} onChangeText={onChange} accessibilityLabel={label} autoFocus={isFocused} multiline scrollEnabled style={[styles.text, { color: theme.ink, fontSize: size, lineHeight: Math.round(size * 1.35) }]} />
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  text: { flex: 1, paddingHorizontal: 18, paddingTop: 12, textAlignVertical: 'top' }
})
