import { useHeaderHeight } from '@react-navigation/elements'
import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import { KeyboardAwareLegendList, useKeyboardChatComposerInset, useKeyboardScrollToEnd } from '@legendapp/list/keyboard'
import type { LegendListRef } from '@legendapp/list/react-native'
import { type ComponentRef, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native'
import { KeyboardStickyView } from 'react-native-keyboard-controller'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { addingQuote, isSameQuote, quoted, quoteOfMessage } from '@/features/composer/quotes'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import { profileOf } from '@/model/contact'
import { useActiveGateway, useThread } from '@/model/react'
import { useModel } from '@/model/observable'
import { ConnectionNote } from './ConnectionNote'
import { Button } from './Controls'
import { Bots } from './Lines'
import { MessageBox } from './MessageBox'
import { Message } from './Message'
import { ChatFiles } from './Picture'
import type { Asked } from './QuoteChips'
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

  const [asked, setAsked] = useState<Asked>({ count: 0, index: 0 })
  const reply = useCallback(
    (item: TranscriptItem) => {
      const said = quoted(item, gateway?.contact(id)?.name ?? '')
      if (!gateway || !said) return
      const draft = gateway.drafts.entry(id)
      const quote = quoteOfMessage(said.author, said.text)
      const quotes = addingQuote(draft.quotes, quote)
      draft.setQuotes(quotes)
      setAsked(({ count }) => ({ count: count + 1, index: quotes.findIndex((other) => isSameQuote(other, quote)) }))
    },
    [gateway, id]
  )

  const contact = gateway?.contact(id)
  const files = useMemo(() => (gateway && contact ? { gatewayId: gateway.id, isDemo: gateway.isDemo, profile: profileOf(contact), sessionId: thread?.sessionId ?? null } : null), [gateway, contact, thread?.sessionId])
  if (!gateway || !contact || !thread) return <View style={[styles.screen, { backgroundColor: theme.pane }]} />
  const rows = chatRows(thread)
  return (
    <Bots.Provider value={gateway.contacts}>
      <ChatFiles.Provider value={files}>
        <View style={[styles.screen, { backgroundColor: theme.pane }]}>
          <KeyboardAwareLegendList<ChatRow>
            ref={list}
            // A long demo chat's history comes a moment after the chat: a new list, at its end.
            dataKey={`${id}:${thread.transcriptLoad}`}
            style={styles.screen}
            contentContainerStyle={{ paddingTop: header + 8, paddingBottom: 10, paddingHorizontal: 12 }}
            contentInsetAdjustmentBehavior="never"
            scrollIndicatorInsets={{ top: header - insets.top, bottom: 0 }}
            contentInsetEndAdjustment={contentInsetEndAdjustment}
            keyboardOffset={insets.bottom}
            freeze={freeze}
            data={rows}
            keyExtractor={(row) => row.key}
            getItemType={(row) => (row.kind === 'item' ? row.item.content.kind : row.kind)}
            renderItem={({ item }) => <Message row={item} thread={thread} name={contact.name} reply={reply} />}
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
          {rows.length === 0 && (
            <View style={styles.empty}>
              {thread.phase === 'failed' ? (
                <>
                  <Text style={[styles.words, { color: theme.secondary }]}>{thread.failure ?? 'This chat couldn’t load.'}</Text>
                  <Button title="Try Again" onPress={() => gateway.openThread(contact)} />
                </>
              ) : thread.phase === 'loading' ? (
                <ActivityIndicator />
              ) : (
                <Text style={[styles.words, { color: theme.secondary }]}>Say hello to {contact.name}.</Text>
              )}
            </View>
          )}
          <KeyboardStickyView style={styles.box} offset={{ closed: 0, opened: insets.bottom }}>
            <View ref={box} onLayout={onComposerLayout} style={{ paddingBottom: insets.bottom + 6 }}>
              <ConnectionNote gateway={gateway} subject={`${contact.name}’s chat`} thread={thread} />
              <MessageBox name={contact.name} thread={thread} draft={gateway.drafts.entry(id)} asked={asked} onSent={() => void scrollMessageToEnd({ animated: true, closeKeyboard: false })} />
            </View>
          </KeyboardStickyView>
        </View>
      </ChatFiles.Provider>
    </Bots.Provider>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  empty: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 32 },
  words: { fontSize: 16, lineHeight: 22, textAlign: 'center' },
  box: { position: 'absolute', left: 0, right: 0, bottom: 0 }
})
