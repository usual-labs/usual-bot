/**
 * What a chat and a room share: the list and how it scrolls, what floats over it, and the message
 * box that moves with the keyboard. It opens at the end, or at the first message you hadn't read,
 * and stays at the end while you're there.
 */
import { useHeaderHeight } from '@react-navigation/elements'
import { KeyboardAwareLegendList, useKeyboardChatComposerInset, useKeyboardScrollToEnd } from '@legendapp/list/keyboard'
import type { LegendListRef } from '@legendapp/list/react-native'
import { type ComponentRef, type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { type NativeScrollEvent, type NativeSyntheticEvent, Pressable, StyleSheet, Text, View } from 'react-native'
import { KeyboardStickyView } from 'react-native-keyboard-controller'
import { useReducedMotion, useSharedValue } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { announce } from '@/components/announce'
import { foundAnnouncement } from '@/features/thread/announcements'
import { useNewBelow } from '@/features/thread/NewMessagesPill'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import { stopwatch, Tally, watch } from '@/model/watch/watch'
import { Symbol } from '../Symbol'
import { useTheme } from '../theme'
import { noteShown } from '../watch/opening'
import { useScrollWatch } from '../watch/useScrollWatch'
import type { Marks } from './place'
import { type ChatRow, holds } from './rows'
import { TimesPull } from './Swipes'

/** What a chat costs to draw while it changes: how often, and the longest. */
const drawing = new Tally('chat.drawn')
/** Scrolled this far up from the newest message, there's a way back down. */
const farPoints = 500
/** This near the end counts as at it. */
const nearPoints = 60

export interface FrameProps {
  chat: string
  /** Another copy of the chat: it starts over. */
  load: number
  rows: ChatRow[]
  renderRow: (row: ChatRow) => ReactNode
  /** What the end grew by that others said, for the count on the way back down. */
  received: number
  /** A message to go to. */
  target: number | null
  onJumped: () => void
  marks: Marks
  /** Before the first message, or instead of any. */
  header?: ReactNode
  /** Under the chat's name: find, pins. */
  top?: ReactNode
  /** The message box and what sits over it. `sent` is for when something of yours went: the end comes back. */
  bottom: (sent: (closesKeyboard: boolean) => void) => ReactNode
}

export function Frame({ chat, load, rows, renderRow, received, target, onJumped, marks, header, top, bottom }: FrameProps) {
  const drawMs = stopwatch()
  const theme = useTheme()
  const insets = useSafeAreaInsets()
  const bar = useHeaderHeight()
  const isCalm = useReducedMotion()
  const list = useRef<LegendListRef>(null)
  const box = useRef<ComponentRef<typeof View>>(null)
  const { contentInsetEndAdjustment, onComposerLayout } = useKeyboardChatComposerInset(list, box, 64 + insets.bottom)
  const { freeze, scrollMessageToEnd } = useKeyboardScrollToEnd({ listRef: list })
  const { expectMove, handlers } = useScrollWatch('chat', chat)
  const [isFar, setFar] = useState(false)
  const [atEnd, setAtEnd] = useState(true)
  const news = useNewBelow(received, load, atEnd)
  const times = useSharedValue(0)
  useLayoutEffect(() => {
    drawing.add('times')
    drawing.most('most_ms', drawMs())
  })

  // Where it opens is settled as the list is made: the first unread at the top, or the end.
  const opening = useMemo(() => {
    const at = target ?? null
    const index = rows.findIndex((row) => (at === null ? 'isNew' in row && row.isNew : holds(row, at)))
    return index < 0 ? null : { index, viewPosition: at === null ? 0 : 0.35, viewOffset: at === null ? -(bar + 8) : 0 }
    // Only for a new list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chat, load, rows.length > 0])

  const latest = useRef(rows)
  latest.current = rows
  const going = target !== null && rows.some((row) => holds(row, target))
  useEffect(() => {
    if (target === null || !going) return
    const index = latest.current.findIndex((row) => holds(row, target))
    const row = latest.current[index]!
    watch('chat.jump', { chat, rows_up: latest.current.length - 1 - index })
    expectMove()
    void list.current?.scrollToIndex({ index, viewPosition: 0.35, animated: !isCalm })
    marks.find(target)
    if (row.kind === 'item') announce(foundAnnouncement(row.item as TranscriptItem))
    onJumped()
    // Once for each place it's sent to.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, going])

  const scrolled = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    handlers.onScroll(event)
    const { contentOffset, contentSize, layoutMeasurement, contentInset } = event.nativeEvent
    const left = contentSize.height + contentInset.bottom - layoutMeasurement.height - contentOffset.y
    setFar(left > farPoints)
    setAtEnd(left < nearPoints)
  }
  const toNewest = () => {
    expectMove()
    void list.current?.scrollToEnd({ animated: !isCalm })
  }
  const sent = useCallback(
    (closesKeyboard: boolean) => {
      expectMove()
      void scrollMessageToEnd({ animated: true, closeKeyboard: closesKeyboard })
    },
    [expectMove, scrollMessageToEnd]
  )

  return (
    <TimesPull.Provider value={times}>
      <View style={[styles.screen, { backgroundColor: theme.pane }]}>
        <KeyboardAwareLegendList<ChatRow>
          // A long chat's history comes a moment after the chat: a new list, at its end.
          key={`${chat}:${load}:${rows.length > 0}`}
          ref={list}
          style={styles.screen}
          contentContainerStyle={{ paddingTop: bar + 8, paddingBottom: 10, paddingHorizontal: 12 }}
          contentInsetAdjustmentBehavior="never"
          scrollIndicatorInsets={{ top: bar - insets.top, bottom: 0 }}
          contentInsetEndAdjustment={contentInsetEndAdjustment}
          keyboardOffset={insets.bottom}
          freeze={freeze}
          data={rows}
          keyExtractor={(row) => row.key}
          getItemType={(row) => (row.kind === 'item' ? row.item.content.kind : row.kind)}
          renderItem={({ item }) => renderRow(item)}
          ListHeaderComponent={header ? <>{header}</> : undefined}
          estimatedItemSize={160}
          drawDistance={500}
          onLoad={({ elapsedTimeInMs }) => noteShown(chat, rows.length, elapsedTimeInMs)}
          onScroll={scrolled}
          onScrollBeginDrag={handlers.onScrollBeginDrag}
          alignItemsAtEnd={rows.length > 0}
          {...(opening ? { initialScrollIndex: opening } : { initialScrollAtEnd: true })}
          maintainScrollAtEnd
          maintainVisibleContentPosition
          keyboardLiftBehavior="whenAtEnd"
          keyboardDismissMode="interactive"
          keyboardShouldPersistTaps="handled"
        />
        {top && (
          <View style={[styles.top, { top: bar + 4 }]} pointerEvents="box-none">
            {top}
          </View>
        )}
        <KeyboardStickyView style={styles.box} offset={{ closed: 0, opened: insets.bottom }} pointerEvents="box-none">
          {!atEnd && news.count > 0 ? (
            <View style={[styles.pill, { backgroundColor: theme.newLine }]}>
              <Pressable onPress={toNewest} accessibilityRole="button" hitSlop={8} style={styles.count}>
                <Symbol name="arrow.down" size={14} color="#ffffff" />
                <Text style={styles.news}>{news.count === 1 ? '1 new message' : `${news.count} new messages`}</Text>
              </Pressable>
              <Pressable onPress={news.dismiss} accessibilityRole="button" accessibilityLabel="Stay here" hitSlop={10}>
                <Symbol name="xmark" size={12} color="#ffffff" />
              </Pressable>
            </View>
          ) : (
            isFar && (
              <Pressable onPress={toNewest} accessibilityRole="button" accessibilityLabel="Go to the newest message" hitSlop={8} style={[styles.newest, { backgroundColor: theme.floating, borderColor: theme.border }]}>
                <Symbol name="arrow.down" size={18} color={theme.ink} />
              </Pressable>
            )
          )}
          <View ref={box} onLayout={onComposerLayout} style={{ paddingBottom: insets.bottom + 6 }}>
            {bottom(sent)}
          </View>
        </KeyboardStickyView>
      </View>
    </TimesPull.Provider>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  top: { position: 'absolute', left: 12, right: 12, gap: 6 },
  box: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  newest: { alignSelf: 'center', width: 40, height: 40, borderRadius: 20, borderWidth: 1, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  pill: { alignSelf: 'center', height: 36, borderRadius: 18, flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 14, paddingRight: 12, marginBottom: 8 },
  count: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  news: { color: '#ffffff', fontSize: 14, fontWeight: '600' }
})
