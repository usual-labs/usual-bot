import { useHeaderHeight } from '@react-navigation/elements'
import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import { KeyboardAwareLegendList, useKeyboardChatComposerInset, useKeyboardScrollToEnd } from '@legendapp/list/keyboard'
import type { LegendListRef } from '@legendapp/list/react-native'
import { type ComponentRef, useEffect, useRef } from 'react'
import { StyleSheet, View } from 'react-native'
import { KeyboardStickyView } from 'react-native-keyboard-controller'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useActiveGateway, useThread } from '@/model/react'
import { useModel } from '@/model/observable'
import { MessageBox } from './MessageBox'
import { Message } from './Message'
import { type ChatRow, chatRows } from './rows'
import type { Screens } from './screens'
import { useTheme } from './theme'

/** A chat with a Bot. What the trial is for: how it scrolls, and how the box moves with the keyboard. */
export function ChatScreen({ route }: NativeStackScreenProps<Screens, 'Chat'>) {
  const { id } = route.params
  const gateway = useActiveGateway()
  const thread = useThread(id)
  // A reply's words come apart from the rest of the chat (`StreamSignal`).
  useModel(thread?.streaming)
  const theme = useTheme()
  const insets = useSafeAreaInsets()
  const header = useHeaderHeight()
  const list = useRef<LegendListRef>(null)
  const box = useRef<ComponentRef<typeof View>>(null)
  const { contentInsetEndAdjustment, onComposerLayout } = useKeyboardChatComposerInset(list, box, 64 + insets.bottom)
  const { freeze, scrollMessageToEnd } = useKeyboardScrollToEnd({ listRef: list })

  useEffect(() => {
    gateway?.setVisibleContact(id)
    return () => gateway?.setVisibleContact(null)
  }, [gateway, id])

  if (!thread) return <View style={[styles.screen, { backgroundColor: theme.pane }]} />
  return (
    <View style={[styles.screen, { backgroundColor: theme.pane }]}>
      <KeyboardAwareLegendList<ChatRow>
        ref={list}
        // A long demo chat's history comes a moment after the chat: a new list, at its end.
        dataKey={`${id}:${thread.transcriptLoad}`}
        style={styles.screen}
        contentContainerStyle={{ paddingTop: header + 8, paddingHorizontal: 12 }}
        contentInsetAdjustmentBehavior="never"
        scrollIndicatorInsets={{ top: header - insets.top, bottom: 0 }}
        contentInsetEndAdjustment={contentInsetEndAdjustment}
        keyboardOffset={insets.bottom}
        freeze={freeze}
        data={chatRows(thread)}
        keyExtractor={(row) => row.key}
        getItemType={(row) => (row.kind === 'item' ? row.item.content.kind : row.kind)}
        renderItem={({ item }) => <Message row={item} />}
        estimatedItemSize={160}
        drawDistance={500}
        alignItemsAtEnd
        initialScrollAtEnd
        maintainScrollAtEnd
        maintainVisibleContentPosition
        keyboardLiftBehavior="whenAtEnd"
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
      />
      <KeyboardStickyView style={styles.box} offset={{ closed: 0, opened: insets.bottom }}>
        <View ref={box} onLayout={onComposerLayout} style={{ paddingBottom: insets.bottom + 6 }}>
          <MessageBox name={route.params.name} thread={thread} onSent={() => void scrollMessageToEnd({ animated: true, closeKeyboard: false })} />
        </View>
      </KeyboardStickyView>
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  box: { position: 'absolute', left: 0, right: 0, bottom: 0 }
})
