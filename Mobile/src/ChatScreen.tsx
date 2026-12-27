import { useHeaderHeight } from '@react-navigation/elements'
import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import { KeyboardAwareLegendList, useKeyboardChatComposerInset, useKeyboardScrollToEnd } from '@legendapp/list/keyboard'
import type { LegendListRef } from '@legendapp/list/react-native'
import { type ComponentRef, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, type NativeScrollEvent, type NativeSyntheticEvent, Pressable, StyleSheet, Text, View } from 'react-native'
import { KeyboardStickyView } from 'react-native-keyboard-controller'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { addingQuote, isSameQuote, quoted, quoteOfMessage } from '@/features/composer/quotes'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import { profileOf } from '@/model/contact'
import { useActiveGateway, useThread } from '@/model/react'
import { useModel } from '@/model/observable'
import { stopwatch, Tally } from '@/model/watch/watch'
import { calls } from './call/current'
import { ConnectionNote } from './ConnectionNote'
import { Button } from './Controls'
import { Bots } from './Lines'
import { MessageBox } from './MessageBox'
import { Message } from './Message'
import { ChatFiles } from './Picture'
import type { Asked } from './QuoteChips'
import { type ChatRow, chatRows } from './rows'
import { HeaderButton, useBotScreens } from './screen/ways'
import type { Screens } from './screens'
import { Symbol } from './Symbol'
import { useTheme } from './theme'
import { noteShown } from './watch/opening'
import { useScrollWatch } from './watch/useScrollWatch'

/** What a chat costs to draw while it changes: how often, and the longest. */
const drawing = new Tally('chat.drawn')
/** Scrolled this far up from the newest message, there's a way back down. */
const farPoints = 500

/** A chat with a Bot. What the trial is for: how it scrolls, and how the box moves with the keyboard. */
export function ChatScreen({ route, navigation }: NativeStackScreenProps<Screens, 'Chat'>) {
  const { id, name } = route.params
  const drawMs = stopwatch()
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
  const { expectMove, handlers } = useScrollWatch('chat', id)
  const [isFar, setFar] = useState(false)
  useLayoutEffect(() => {
    drawing.add('times')
    drawing.most('most_ms', drawMs())
  })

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
  const ways = useBotScreens(gateway, contact)
  useModel(calls)
  const isOnCall = calls.current?.chat === id
  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <View style={styles.buttons}>
          {ways.hasBrowser && <HeaderButton symbol="globe" label={`Watch ${name}’s browser`} onPress={() => navigation.navigate('Browser', { id, name })} />}
          {ways.hasComputer && <HeaderButton symbol="display" label={`Watch ${name}’s computer`} onPress={() => navigation.navigate('Computer', { id, name })} />}
          <HeaderButton symbol={isOnCall ? 'phone.fill' : 'phone'} label={isOnCall ? 'Back to the call' : `Call ${name}`} onPress={() => navigation.navigate('Call', { id, name })} />
        </View>
      )
    })
  }, [navigation, id, name, ways.hasBrowser, ways.hasComputer, isOnCall])
  const files = useMemo(() => (gateway && contact ? { gatewayId: gateway.id, isDemo: gateway.isDemo, profile: profileOf(contact), sessionId: thread?.sessionId ?? null } : null), [gateway, contact, thread?.sessionId])
  if (!gateway || !contact || !thread) return <View style={[styles.screen, { backgroundColor: theme.pane }]} />
  const rows = chatRows(thread)
  const scrolled = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    handlers.onScroll(event)
    const { contentOffset, contentSize, layoutMeasurement, contentInset } = event.nativeEvent
    setFar(contentSize.height + contentInset.bottom - layoutMeasurement.height - contentOffset.y > farPoints)
  }
  const toNewest = () => {
    expectMove()
    void list.current?.scrollToEnd({ animated: true })
  }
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
            onLoad={({ elapsedTimeInMs }) => noteShown(id, rows.length, elapsedTimeInMs)}
            onScroll={scrolled}
            onScrollBeginDrag={handlers.onScrollBeginDrag}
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
            {isFar && (
              <Pressable onPress={toNewest} accessibilityRole="button" accessibilityLabel="Go to the newest message" hitSlop={8} style={[styles.newest, { backgroundColor: theme.floating, borderColor: theme.border }]}>
                <Symbol name="arrow.down" size={18} color={theme.ink} />
              </Pressable>
            )}
            <View ref={box} onLayout={onComposerLayout} style={{ paddingBottom: insets.bottom + 6 }}>
              <ConnectionNote gateway={gateway} subject={`${contact.name}’s chat`} thread={thread} />
              <MessageBox name={contact.name} gateway={gateway} profile={profileOf(contact)} thread={thread} draft={gateway.drafts.entry(id)} asked={asked} onSent={() => {
                  expectMove()
                  void scrollMessageToEnd({ animated: true, closeKeyboard: false })
                }} />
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
  box: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  buttons: { flexDirection: 'row', gap: 4 },
  newest: { alignSelf: 'center', width: 40, height: 40, borderRadius: 20, borderWidth: 1, alignItems: 'center', justifyContent: 'center', marginBottom: 8 }
})
