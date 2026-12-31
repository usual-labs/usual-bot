/**
 * What a chat and a room share: the list and how it scrolls, what floats over it, and the message
 * box that moves with the keyboard. It opens at the end, or at the first message you hadn't read,
 * and stays at the end while you're there.
 */
import { useHeaderHeight } from '@react-navigation/elements'
import { KeyboardAwareLegendList, useKeyboardChatComposerInset } from '@legendapp/list/keyboard'
import type { LegendListRef } from '@legendapp/list/react-native'
import { type ComponentRef, type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { type NativeScrollEvent, type NativeSyntheticEvent, StyleSheet, Text, View } from 'react-native'
import { KeyboardStickyView } from 'react-native-keyboard-controller'
import { useReducedMotion, useSharedValue } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { announce } from '@/components/announce'
import { foundAnnouncement } from '@/features/thread/announcements'
import { useNewBelow } from '@/features/thread/NewMessagesPill'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import { stopwatch, Tally, watch } from '@/model/watch/watch'
import { ScrollEdges } from '../../modules/phone-parts'
import { PlainButton } from '../Controls'
import { Boundary } from '../kit/Boundary'
import { useTapAway } from '../kit/tapAway'
import { Symbol } from '../Symbol'
import { useTheme } from '../theme'
import { noteShown } from '../watch/opening'
import { useScrollWatch } from '../watch/useScrollWatch'
import { AfterSend } from './afterSend'
import { type Marks, usePlace } from './place'
import { type ChatRow, holds } from './rows'
import { capsuleHeight } from './Status'
import { Details, TimesPull } from './Swipes'
import { sentTap, useReplyTaps } from './taps'

/** What a chat costs to draw while it changes: how often, and the longest. */
const drawing = new Tally('chat.drawn')
/** Scrolled this far up from the newest message, there's a way back down. */
const farPoints = 500
/** This near the end counts as at it. */
const nearPoints = 60
/** Older messages load once this few screens are left above. */
const screensAbove = 2
/** After rows came in, for the list to have put you back where you were. */
const settleMs = 250
/** This many at the end are always drawn: the way down to a new message is known from anywhere. */
const keptRows = 4
const ends = { bottom: keptRows }
/** How far above the message box the floor behind it fades out. */
const fade = 24

export interface FrameProps {
  chat: string
  /** Another copy of the chat: it starts over. */
  load: number
  /** How often what you were missing left a NEW line in it (`ChatThread.lineLoads`). */
  lineLoads: number
  /** Changes when the chat is opened again while it's here, as from a notification. */
  asked: number | undefined
  rows: ChatRow[]
  renderRow: (row: ChatRow) => ReactNode
  /** What the end grew by that others said, for the count on the way back down. */
  received: number
  /** How many messages the Bots wrote here, and whether one is at work: what you feel arriving. */
  replies: number
  isRunning: boolean
  /** The Bot's page or the room's details. */
  showDetails: () => void
  /** A message to go to. */
  target: number | null
  onJumped: () => void
  marks: Marks
  /** The row that waits on you, for the way down to say so (Settings › Labs). */
  asksAt: ChatRow['kind'] | null
  /** Before the first message, or instead of any. */
  header?: ReactNode
  /** Near the first message: there are older ones to load. */
  onStart?: () => void
  /** Under the chat's name: find, pins. */
  top?: ReactNode
  /** The message box and what sits over it. `sent` is for when something of yours went: the end comes back. */
  bottom: (sent: (closesKeyboard: boolean) => void) => ReactNode
  /** Over the message box, as tall as `capsuleHeight`, moving nothing. `showCards` goes to what waits on you. */
  floating?: (showCards: () => void) => ReactNode
}

export function Frame({ chat, load, lineLoads, asked, rows, renderRow, received, replies, isRunning, showDetails, target, onJumped, marks, asksAt, header, onStart, top, bottom, floating }: FrameProps) {
  const drawMs = stopwatch()
  const theme = useTheme()
  const { finder } = usePlace()
  const insets = useSafeAreaInsets()
  // Low, like other messengers', and clear of the keys while they're up.
  const under = insets.bottom > 0 ? insets.bottom - 8 : 12
  const lift = under - 10
  const bar = useHeaderHeight()
  const isCalm = useReducedMotion()
  const list = useRef<LegendListRef>(null)
  const box = useRef<ComponentRef<typeof View>>(null)
  const { contentInsetEndAdjustment, onComposerLayout } = useKeyboardChatComposerInset(list, box, 64 + under)
  const [afterSend] = useState(() => new AfterSend())
  const isUp = useRef(false)
  const { expectMove, handlers } = useScrollWatch('chat', chat)
  const tapAway = useTapAway()
  const [isFar, setFar] = useState(false)
  const [atEnd, setAtEnd] = useState(true)
  const [isAskBelow, setAskBelow] = useState(false)
  const news = useNewBelow(received, load, atEnd)
  useReplyTaps(load, replies, isRunning)
  const times = useSharedValue(0)
  useLayoutEffect(() => {
    drawing.add('times')
    drawing.most('most_ms', drawMs())
  })

  // A chat still at its end opens again, at the first of what it was missing. One you've gone up in only
  // when you asked for it, before or after that came: `goes` waits for the line, `passed` is a line that waits for you.
  const lines = useRef({ seen: lineLoads, asked, opens: 0, goes: false, passed: false })
  if (lines.current.seen !== lineLoads || lines.current.asked !== asked) {
    const was = lines.current
    const isMore = was.seen !== lineLoads
    const goes = was.goes || was.asked !== asked
    const opensAgain = isMore ? goes || !isUp.current : was.passed
    lines.current = { seen: lineLoads, asked, opens: was.opens + (opensAgain ? 1 : 0), goes: goes && !opensAgain, passed: isMore && !opensAgain }
  }
  const { opens } = lines.current

  // Where it opens is settled as the list is made: the first unread in the middle, or the end. By `viewPosition`
  // only: the list takes a negative `viewOffset` as leave to scroll that far past its end.
  const opening = useMemo(() => {
    const at = target ?? null
    const index = rows.findIndex((row) => (at === null ? row.kind === 'new' : holds(row, at)))
    return index < 0 ? null : { index, viewPosition: at === null ? 0.5 : 0.35 }
    // Only for a new list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chat, load, opens, rows.length > 0])

  // The list finds that place by a guess at the message box's height, and hears the real one, with its bars and quotes,
  // a frame or two later: the first message you hadn't read could be behind them.
  const placeAgain = () => {
    if (opening) requestAnimationFrame(() => requestAnimationFrame(() => void list.current?.scrollToIndex({ ...opening, animated: false })))
  }

  // A long chat's history comes a moment after the chat: a new list, at its end.
  const made = `${chat}:${load}:${opens}:${rows.length > 0}`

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
    marks.find(target, finder.outlines(target))
    if (row.kind === 'item') announce(foundAnnouncement(row.item as TranscriptItem))
    onJumped()
    // Once for each place it's sent to.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, going])

  const askIndex = () => latest.current.findLastIndex((row) => row.kind === (asksAt ?? 'cards'))
  const lookForAsk = () => setAskBelow(asksAt !== null && (list.current?.getState()?.end ?? Infinity) < askIndex())
  // It can come, or be answered, while you're further up.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(lookForAsk, [asksAt, rows.length])
  const scrolled = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    handlers.onScroll(event)
    tapAway.moved()
    const { contentOffset, contentSize, layoutMeasurement, contentInset } = event.nativeEvent
    const left = contentSize.height + contentInset.bottom - layoutMeasurement.height - contentOffset.y
    setFar(left > farPoints)
    setAtEnd(left < nearPoints)
    isUp.current = left >= nearPoints
    lookForAsk()
    if (contentOffset.y < screensAbove * layoutMeasurement.height) onStart?.()
  }
  // A chat that opens near its start, or is still near it after a page came, has no scroll to go by.
  useEffect(() => {
    if (!onStart) return
    const timer = setTimeout(() => {
      const at = list.current?.getState()
      if (at && at.scroll < screensAbove * at.scrollLength) onStart()
    }, settleMs)
    return () => clearTimeout(timer)
  }, [onStart, made, rows.length])
  const toNewest = () => {
    expectMove('end')
    void list.current?.scrollToEnd({ animated: !isCalm })
  }
  const showCards = () => {
    const index = askIndex()
    if (index < 0) return
    expectMove()
    void list.current?.scrollToIndex({ index, viewPosition: 0.5, animated: !isCalm })
  }
  // Shared from another app while this chat was open further up, or at the first message you hadn't read.
  const last = rows.findLast((row) => row.kind !== 'status')
  const shared = last?.kind === 'going' ? last.key : null
  useEffect(() => {
    if (shared === null) return
    const timer = setTimeout(() => isUp.current && toNewest(), settleMs)
    return () => clearTimeout(timer)
    // Once for each.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shared])
  const sent = useCallback(
    (closesKeyboard: boolean) => {
      sentTap()
      expectMove('end')
      const before = latest.current.length
      const isDrawn = () => {
        const now = latest.current.length
        const at = list.current?.getState()
        return now > before && Array.from({ length: keptRows }, (_, up) => now - 1 - up).every((index) => index < 0 || at?.sizeAtIndex(index) !== undefined)
      }
      void afterSend.sent({ isDrawn, toEnd: isUp.current ? () => list.current?.scrollToEnd({ animated: !isCalm }) : null, closesKeyboard })
    },
    [expectMove, afterSend, isCalm]
  )

  return (
    <TimesPull.Provider value={times}>
      <Details.Provider value={showDetails}>
        <View style={[styles.screen, { backgroundColor: theme.pane }]}>
          <KeyboardAwareLegendList<ChatRow>
            key={made}
            ref={list}
            style={styles.screen}
            contentContainerStyle={{ paddingTop: bar + 8, paddingBottom: floating ? Math.max(fade, capsuleHeight + 4) : fade, paddingHorizontal: 16 }}
            contentInsetAdjustmentBehavior="never"
            // iOS adds the safe area to both ends by itself, and the message box's height has the bottom one in it already.
            scrollIndicatorInsets={{ top: bar - insets.top, bottom: -insets.bottom }}
            contentInsetEndAdjustment={contentInsetEndAdjustment}
            keyboardOffset={lift}
            data={rows}
            keyExtractor={(row) => row.key}
            getItemType={(row) => (row.kind === 'item' ? row.item.content.kind : row.kind)}
            renderItem={({ item }) => (
              <Boundary key={item.key} what="message">
                {renderRow(item)}
              </Boundary>
            )}
            ListHeaderComponent={header ? <>{header}</> : undefined}
            estimatedItemSize={160}
            drawDistance={500}
            alwaysRender={ends}
            onLoad={({ elapsedTimeInMs }) => {
              noteShown(chat, rows.length, elapsedTimeInMs)
              placeAgain()
            }}
            onScroll={scrolled}
            onScrollBeginDrag={() => {
              handlers.onScrollBeginDrag()
              lines.current = { ...lines.current, goes: false, passed: false }
            }}
            alignItemsAtEnd={rows.length > 0}
            {...(opening ? { initialScrollIndex: opening } : { initialScrollAtEnd: true })}
            maintainScrollAtEnd
            maintainVisibleContentPosition
            keyboardLiftBehavior="whenAtEnd"
            keyboardDismissMode="interactive"
            keyboardShouldPersistTaps="handled"
            {...tapAway.touches}
          />
          {ScrollEdges && <ScrollEdges list={made} style={styles.edges} />}
          {/* The pane's own colour: text under the clock and the name stayed sharp behind glass alone. */}
          <View pointerEvents="none" style={[styles.scrim, { height: bar, backgroundImage: `linear-gradient(${theme.pane}, ${theme.pane}d9 40%, ${theme.pane}00)` }]} />
          {top && (
            <View style={[styles.top, { top: bar + 4 }]} pointerEvents="box-none">
              {top}
            </View>
          )}
          <KeyboardStickyView style={styles.box} offset={{ closed: 0, opened: lift }} pointerEvents="box-none">
            {!atEnd && isAskBelow ? (
              // One place for the way down: that something waits on you comes before how much is new.
              <PlainButton onPress={showCards} accessibilityRole="button" accessibilityLabel="Needs you. Show what the Bot needs" hitSlop={8} style={[styles.pill, styles.asks, { backgroundColor: theme.needsYouFill, borderColor: theme.needsYouInk }]}>
                <Symbol name="arrow.down" size={14} color={theme.needsYouInk} />
                <Text style={[styles.news, { color: theme.needsYouInk }]}>Needs you</Text>
              </PlainButton>
            ) : !atEnd && news.count > 0 ? (
              <View style={[styles.pill, { backgroundColor: theme.newLine }]}>
                <PlainButton onPress={toNewest} accessibilityRole="button" hitSlop={8} style={styles.count}>
                  <Symbol name="arrow.down" size={14} color="#ffffff" />
                  <Text style={styles.news}>{news.count === 1 ? '1 new message' : `${news.count} new messages`}</Text>
                </PlainButton>
                <PlainButton onPress={news.dismiss} accessibilityRole="button" accessibilityLabel="Stay here" hitSlop={10}>
                  <Symbol name="xmark" size={12} color="#ffffff" />
                </PlainButton>
              </View>
            ) : (
              isFar && (
                <PlainButton onPress={toNewest} accessibilityRole="button" accessibilityLabel="Go to the newest message" hitSlop={8} style={[styles.newest, { backgroundColor: theme.floating, borderColor: theme.border }]}>
                  <Symbol name="arrow.down" size={18} color={theme.ink} />
                </PlainButton>
              )
            )}
            {/* As tall with nothing to say, so the button above it stays put. */}
            {floating && (
              <View pointerEvents="box-none" style={{ height: capsuleHeight, zIndex: 1 }}>
                {floating(showCards)}
              </View>
            )}
            <View ref={box} onLayout={onComposerLayout} style={{ paddingTop: 8, paddingBottom: under }}>
              <View pointerEvents="none" style={[styles.fade, { backgroundImage: `linear-gradient(${theme.pane}00, ${theme.pane})` }]} />
              <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: theme.pane }]} />
              {bottom(sent)}
            </View>
          </KeyboardStickyView>
        </View>
      </Details.Provider>
    </TimesPull.Provider>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  edges: { position: 'absolute', width: 0, height: 0 },
  scrim: { position: 'absolute', top: 0, left: 0, right: 0 },
  fade: { position: 'absolute', top: -fade, left: 0, right: 0, height: fade },
  top: { position: 'absolute', left: 12, right: 12, gap: 6 },
  box: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  newest: { alignSelf: 'center', width: 40, height: 40, borderRadius: 20, borderWidth: 1, alignItems: 'center', justifyContent: 'center', marginBottom: 8, zIndex: 1 },
  pill: { alignSelf: 'center', height: 36, borderRadius: 18, flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 14, paddingRight: 12, marginBottom: 8, zIndex: 1 },
  asks: { gap: 6, paddingRight: 14, borderWidth: 1 },
  count: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  news: { color: '#ffffff', fontSize: 14, fontWeight: '600' }
})
