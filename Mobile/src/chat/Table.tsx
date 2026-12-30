/**
 * A reply's table, as the SwiftUI app draws it on iPhone: on a card of its own with Copy and Expand,
 * sorted by a tap on a column's name. Its words wrap, and past that it scrolls sideways.
 */
import { useHeaderHeight } from '@react-navigation/elements'
import * as Haptics from 'expo-haptics'
import { Fragment, memo, type ReactNode, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { type AccessibilityActionEvent, FlatList, PixelRatio, Pressable, ScrollView, StyleSheet, Text as Plain, useWindowDimensions, View } from 'react-native'
import { GestureDetector, usePinchGesture } from 'react-native-gesture-handler'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { scheduleOnRN } from 'react-native-worklets'
import { announce } from '@/components/announce'
import { columnName, nextSort, sortedOrder, tableCSV, type TableCell, tableHTML, tableMarkdown, type TableModel, type TableSort, tableZoomHome, tableZooms } from '@/features/thread/tableTools'
import { trackedIn } from '@/features/thread/replyLinks'
import { type DetectedItem, detectedParts } from '@/model/chat/detectedText'
import { phraseRanges } from '@/model/search/findPhrase'
import { watch } from '@/model/watch/watch'
import { type MeasuredRun, native } from '../../modules/phone-parts'
import { PlainButton } from '../Controls'
import { Files, type FileSource } from '../files/source'
import type { MenuEntry } from '../kit/Menu'
import { openSheet } from '../kit/pages'
import { asTallAsInside } from '../kit/rows'
import { icon } from '../kit/symbols'
import { Symbol } from '../Symbol'
import { useTheme } from '../theme'
import { foundLook, markedText, useFound } from './found'
import { Hold } from './hold'
import { linkLook, type LinkStates, useLinkStates } from './linkLook'
import { iconRoom, LinkWords } from './LinkWords'
import { runsOf } from './runs'
import { type Letters, lettersOf, useLetters } from './size'
import { type Columns, columnsOf, gap, openingZoom, openWidths, replyWidths } from './tableLayout'
import { copyWords, showDetected, Text } from './Words'

const none: readonly DetectedItem[] = []
/** What's either side of a table on its card, as a bubble's words have. */
const inset = 14
/** Beside a column's name, for how it's sorted, at the chat's own size. */
const arrowRoom = 14 / 18

// MARK: How wide the words are

const cellsOf = (table: TableModel): TableCell[] => [table.header, ...table.rows].flat()

/** Each cell in its looks; `null` for one the reply's own view draws. Its links by their short labels, as they're drawn. */
function drawnCells(table: TableModel, states: LinkStates, theme: ReturnType<typeof useTheme>) {
  return cellsOf(table).map(({ markdown }) => runsOf(markdown)?.map((run) => ({ run, link: run.href === undefined ? null : linkLook(run.href, run.text, states, theme) })) ?? null)
}
type DrawnCells = ReturnType<typeof drawnCells>

function measured(table: TableModel, cells: DrawnCells, letters: Letters): Columns {
  const count = table.header.length
  const size = letters.size * PixelRatio.getFontScale()
  const words = cells.map((cell, index): MeasuredRun[] =>
    cell ? cell.map(({ run, link }) => ({ text: link?.label ?? run.text, isBold: run.isBold === true || index < count, isCode: run.isCode === true, lead: link ? iconRoom : 0 })) : [{ text: cellsOf(table)[index]!.text, isBold: index < count }]
  )
  // Without the phone's own answer (the tests, an older build), about what the letters come to.
  const wide = native?.measureCells?.(words, size) ?? words.map((runs) => [runs, runs.map(({ text }) => ({ text: text.split(/\s+/).sort((a, b) => b.length - a.length)[0]! }))].map((each) => each.reduce((width, { text }) => width + text.length * size * 0.55, 0)) as [number, number])
  return columnsOf(count, wide, arrowRoom * size)
}

// MARK: The rows

interface Grid {
  table: TableModel
  cells: DrawnCells
  items: readonly DetectedItem[]
  sort: TableSort | null
  letters: Letters
  widths: number[]
  /** The room beside the first and the last column. */
  side: number
  /** Opened to read, a column's name is quieter than what's under it. */
  isOpen: boolean
  onSort: (column: number) => void
}

/** `row`: its place in the table as written, the header `-1`. */
const Cells = memo(function Cells({ grid, row, isLast }: { grid: Grid; row: number; isLast: boolean }) {
  const { table, cells, items, sort, letters, widths, side, isOpen, onSort } = grid
  const theme = useTheme()
  const isHeader = row < 0
  const count = table.header.length
  const pad = (6 * letters.size) / 18
  return (
    <View style={[styles.row, { paddingHorizontal: side }, isOpen && { backgroundColor: theme.pane }]}>
      {table.header.map((_, column) => {
        const last = column === count - 1
        const alignment = table.alignments[column]
        const sorted = isHeader && sort?.column === column ? sort : null
        const name = columnName(table, column)
        const cell = (
          <Cell drawn={cells[(row + 1) * count + column]!} cell={isHeader ? table.header[column]! : table.rows[row]![column]!} items={items} letters={letters} isHeader={isHeader} ink={isHeader && isOpen ? theme.secondary : theme.ink} align={alignment === 'trailing' ? 'right' : alignment === 'center' ? 'center' : 'left'} />
        )
        const box = [styles.cell, { width: widths[column], paddingVertical: pad, paddingRight: last ? 0 : gap }, last && styles.last, !isLast && { borderBottomWidth: 1, borderColor: isHeader ? `${theme.secondary}59` : theme.line }]
        if (!isHeader) {
          return (
            <View key={column} style={box} accessible accessibilityLabel={`${name}: ${table.rows[row]![column]!.text}`}>
              {cell}
            </View>
          )
        }
        // Grows and shrinks with iOS's text size, as `measured` counts it: a fixed one takes the name's last letter.
        const room = letters.size * PixelRatio.getFontScale() * arrowRoom
        const arrow = <View style={[styles.arrow, { width: room }]}>{sorted && <Symbol name={sorted.ascending ? 'chevron.up' : 'chevron.down'} size={room * 0.8} color={theme.secondary} />}</View>
        return (
          <PlainButton key={column} onPress={() => onSort(column)} accessibilityRole="button" accessibilityLabel={name} accessibilityValue={{ text: sorted ? (sorted.ascending ? 'Sorted ascending' : 'Sorted descending') : 'Not sorted' }} accessibilityHint="Sorts the table by this column" style={[box, styles.name]}>
            {alignment === 'trailing' && arrow}
            <View style={styles.words}>{cell}</View>
            {alignment !== 'trailing' && arrow}
          </PlainButton>
        )
      })}
    </View>
  )
})

function Cell({ drawn, cell, items, letters, isHeader, ink, align }: { drawn: DrawnCells[number]; cell: TableCell; items: readonly DetectedItem[]; letters: Letters; isHeader: boolean; ink: string; align: 'left' | 'center' | 'right' }) {
  const theme = useTheme()
  const source = useContext(Files)
  const found = useFound()
  if (!drawn) return <Text text={cell.markdown} items={items} letters={letters} />
  const ranges = found ? phraseRanges(found.phrase, drawn.map(({ run }) => run.text).join('')) : []
  const mark = found && foundLook(found, theme)
  let at = 0
  /** The next words, marked where Find's phrase is in them. */
  const next = (words: string) => {
    at += words.length
    return markedText(words, at - words.length, ranges, mark)
  }
  return (
    <Plain style={{ fontSize: letters.size, lineHeight: letters.line, color: ink, textAlign: align, fontWeight: isHeader ? '600' : '400' }}>
      {drawn.map(({ run, link }, index) => {
        const look = [run.isBold && styles.bold, run.isItalic && styles.italic, run.isStruck && styles.struck, run.isCode && { fontFamily: 'ui-monospace', fontSize: letters.size * 0.9, color: theme.codeInk, backgroundColor: theme.codeChip }]
        // A shortened one is marked whole: what was found may not show in it.
        if (run.href !== undefined) return <LinkWords key={index} href={run.href} words={run.text} look={link} size={letters.size} style={next(run.text) === run.text ? look : [...look, mark]} />
        return (
          <Plain key={index} style={look}>
            {detectedParts(run.text, items).map((piece, place) => {
              const words = next(piece.text)
              return piece.item === null ? (
                <Fragment key={place}>{words}</Fragment>
              ) : (
                <Plain key={place} onPress={() => showDetected(items[piece.item!]!, source)} accessibilityRole="button" style={styles.line}>
                  {words}
                </Plain>
              )
            })}
          </Plain>
        )
      })}
    </Plain>
  )
}

// MARK: In a reply

function useTable(table: TableModel, sort: TableSort | null) {
  const theme = useTheme()
  const written = useMemo(() => tableMarkdown(table, table.rows.map((_, index) => index)), [table])
  const states = useLinkStates(trackedIn(written).length > 0 ? written : '')
  const cells = useMemo(() => drawnCells(table, states, theme), [table, states, theme])
  const order = useMemo(() => sortedOrder(table, sort), [table, sort])
  const copy = () => {
    void Haptics.selectionAsync()
    copyTable(table, order)
  }
  return { cells, order, copy }
}

function copyTable(table: TableModel, order: readonly number[]) {
  const tabs = [table.header, ...order.map((index) => table.rows[index]!)].map((row) => row.map(({ text }) => (/["\t\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text)).join('\t')).join('\n')
  const markdown = tableMarkdown(table, order)
  if (native?.copyTable) void native.copyTable(tableHTML(table, order), tabs, markdown).then(() => announce('Copied'))
  else copyWords(markdown)
}

const wider = 'arrow.up.left.and.arrow.down.right'

/**
 * `room`: the widest it may be; none in a bubble or a page, where it takes the width it's given and
 * has no card of its own.
 */
export function Table({ table, items = none, room: most = null }: { table: TableModel; items?: readonly DetectedItem[]; room?: number | null }) {
  const theme = useTheme()
  const hold = useContext(Hold)
  const letters = useLetters()
  const source = useContext(Files)
  const window = useWindowDimensions()
  const [given, setGiven] = useState(window.width - 100)
  const [sort, setSort] = useState<TableSort | null>(null)
  const [copied, setCopied] = useState(false)
  const { cells, order, copy } = useTable(table, sort)
  const side = most === null ? 0 : inset
  const { widths, scrolls } = useMemo(() => replyWidths(measured(table, cells, letters), (most ?? given) - 2 * side), [table, cells, letters, most, given, side])
  useEffect(() => {
    if (!copied) return
    const ends = setTimeout(() => setCopied(false), 1_500)
    return () => clearTimeout(ends)
  }, [copied])

  const onSort = useRef((column: number) => setSort((now) => nextSort(now, column))).current
  const grid = useMemo<Grid>(() => ({ table, cells, items, sort, letters, widths, side, isOpen: false, onSort }), [table, cells, items, sort, letters, widths, side, onSort])
  const take = () => {
    copy()
    setCopied(true)
  }
  const expand = () => {
    watch('table.opened', { rows: table.rows.length, columns: table.header.length })
    openSheet({ title: 'Table', name: 'table', render: () => <OpenTable table={table} items={items} first={sort} source={source} /> })
  }
  // Over the message's own: what a hold on the table is most likely for.
  const mine: MenuEntry[] = [
    { kind: 'item', label: 'Copy Table', icon: icon('tablecells'), onSelect: take },
    { kind: 'item', label: 'Expand', icon: icon(wider), onSelect: expand }
  ]
  const rows = [-1, ...order].map((row, index) => <Cells key={row} grid={grid} row={row} isLast={index === order.length} />)
  return (
    <Pressable
      accessible={false}
      delayLongPress={350}
      onLongPress={hold ? () => hold(mine) : undefined}
      onLayout={most === null ? ({ nativeEvent }) => setGiven(nativeEvent.layout.width) : undefined}
      accessibilityLabel="Table"
      accessibilityActions={[
        { name: 'csv', label: 'Copy as CSV' },
        { name: 'markdown', label: 'Copy as Markdown' }
      ]}
      onAccessibilityAction={({ nativeEvent }: AccessibilityActionEvent) => copyWords(nativeEvent.actionName === 'csv' ? tableCSV(table, order) : tableMarkdown(table, order))}
      style={[styles.table, most !== null && [styles.card, { backgroundColor: theme.bubble }]]}
    >
      {scrolls ? <Sideways fade={most === null ? null : theme.bubble}>{rows}</Sideways> : rows}
      <View style={[styles.tools, { right: Math.max(0, side - 6) }]} pointerEvents="box-none">
        <Tool symbol={copied ? 'checkmark' : 'doc.on.doc'} label={copied ? 'Copied' : 'Copy Table'} onPress={take} />
        <Tool symbol={wider} label="Expand" onPress={expand} />
      </View>
    </Pressable>
  )
}

function Tool({ symbol, label, onPress }: { symbol: string; label: string; onPress: () => void }) {
  const theme = useTheme()
  return (
    <Pressable onPress={onPress} hitSlop={8} accessibilityRole="button" accessibilityLabel={label} style={({ pressed }) => [styles.tool, pressed && styles.pressed]}>
      <Symbol name={symbol} size={17} color={theme.secondary} />
    </Pressable>
  )
}

/** More than fits: it fades at the side that has more. */
function Sideways({ fade, children }: { fade: string | null; children: ReactNode }) {
  const [more, setMore] = useState({ left: false, right: true })
  return (
    <View>
      <ScrollView
        horizontal
        style={asTallAsInside}
        showsHorizontalScrollIndicator={false}
        scrollEventThrottle={32}
        onScroll={({ nativeEvent: { contentOffset, contentSize, layoutMeasurement } }) => {
          const left = contentOffset.x > 1
          const right = contentSize.width - contentOffset.x - layoutMeasurement.width > 1
          if (left !== more.left || right !== more.right) setMore({ left, right })
        }}
      >
        <View>{children}</View>
      </ScrollView>
      {fade && more.left && <View pointerEvents="none" style={[styles.fade, { left: 0, backgroundImage: `linear-gradient(to left, ${fade}00, ${fade} 58%)` }]} />}
      {fade && more.right && <View pointerEvents="none" style={[styles.fade, { right: 0, backgroundImage: `linear-gradient(to right, ${fade}00, ${fade} 58%)` }]} />}
    </View>
  )
}

// MARK: Opened to read

const pillRoom = 52

/** The whole table: its columns' names stay while the rows move under them, and a pinch or the buttons change how large its words are. */
function OpenTable({ table, items, first, source }: { table: TableModel; items: readonly DetectedItem[]; first: TableSort | null; source: FileSource | null }) {
  return (
    <Files.Provider value={source}>
      <OpenRows table={table} items={items} first={first} />
    </Files.Provider>
  )
}

function OpenRows({ table, items, first }: { table: TableModel; items: readonly DetectedItem[]; first: TableSort | null }) {
  const theme = useTheme()
  const { size } = useLetters()
  const bar = useHeaderHeight()
  const insets = useSafeAreaInsets()
  const window = useWindowDimensions()
  const [sort, setSort] = useState(first)
  const [copied, setCopied] = useState(false)
  const { cells, order, copy } = useTable(table, sort)
  const room = window.width - 2 * 16
  const lettersAt = (level: number) => lettersOf(size * tableZooms[level]!)
  const [zoom, setZoom] = useState(() => openingZoom(tableZoomHome, room, (level) => measured(table, cells, lettersAt(level))))
  const step = (by: number) =>
    setZoom((level) => {
      const next = Math.min(tableZooms.length - 1, Math.max(0, level + by))
      if (next !== level) void Haptics.selectionAsync()
      return next
    })
  const letters = useMemo(() => lettersAt(zoom), [zoom, size]) // eslint-disable-line react-hooks/exhaustive-deps
  const { widths, scrolls } = useMemo(() => openWidths(measured(table, cells, letters), room), [table, cells, letters, room])
  const onSort = useRef((column: number) => setSort((now) => nextSort(now, column))).current
  const grid = useMemo<Grid>(() => ({ table, cells, items, sort, letters, widths, side: 16, isOpen: true, onSort }), [table, cells, items, sort, letters, widths, onSort])
  const across = Math.max(window.width, widths.reduce((total, width) => total + width, 0) + 32)
  const pinch = usePinchGesture({
    onDeactivate: ({ scale }) => {
      'worklet'
      if (scale > 1.15) scheduleOnRN(step, 1)
      else if (scale < 0.87) scheduleOnRN(step, -1)
    }
  })
  useEffect(() => {
    if (!copied) return
    const ends = setTimeout(() => setCopied(false), 1_500)
    return () => clearTimeout(ends)
  }, [copied])
  const button = (symbol: string, label: string, act: () => void, isOn = true) => (
    <Pressable onPress={act} disabled={!isOn} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !isOn }} style={({ pressed }) => [styles.button, (pressed || !isOn) && styles.pressed]}>
      <Symbol name={symbol} size={19} color={theme.ink} />
    </Pressable>
  )
  return (
    <View style={[styles.open, { backgroundColor: theme.pane, paddingTop: bar }]}>
      <GestureDetector gesture={pinch}>
        <ScrollView horizontal scrollEnabled={scrolls} showsHorizontalScrollIndicator={scrolls} contentContainerStyle={{ width: across }}>
          <View style={styles.open}>
            <Cells grid={grid} row={-1} isLast={false} />
            <FlatList data={order} extraData={grid} keyExtractor={String} renderItem={({ item, index }) => <Cells grid={grid} row={item} isLast={index === order.length - 1} />} initialNumToRender={24} contentContainerStyle={{ paddingBottom: insets.bottom + pillRoom + 32 }} />
          </View>
        </ScrollView>
      </GestureDetector>
      <View style={[styles.pill, { bottom: insets.bottom + 8, backgroundColor: theme.floating, borderColor: theme.border }]}>
        {button('minus.magnifyingglass', 'Zoom Out', () => step(-1), zoom > 0)}
        {button('plus.magnifyingglass', 'Zoom In', () => step(1), zoom < tableZooms.length - 1)}
        <View style={[styles.rule, { backgroundColor: `${theme.secondary}59` }]} />
        {button(copied ? 'checkmark' : 'doc.on.doc', copied ? 'Copied' : 'Copy Table', () => {
          copy()
          setCopied(true)
        })}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  table: { paddingTop: 32, alignSelf: 'stretch' },
  card: { borderRadius: 18, paddingBottom: 18, overflow: 'hidden' },
  tools: { position: 'absolute', top: 4, flexDirection: 'row', gap: 16 },
  tool: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.4 },
  row: { flexDirection: 'row' },
  cell: { justifyContent: 'flex-start' },
  last: { flexGrow: 1 },
  name: { flexDirection: 'row' },
  words: { flexGrow: 1, flexShrink: 1 },
  arrow: { alignItems: 'center', paddingTop: 5 },
  bold: { fontWeight: '600' },
  italic: { fontStyle: 'italic' },
  struck: { textDecorationLine: 'line-through' },
  line: { textDecorationLine: 'underline' },
  fade: { position: 'absolute', top: 0, bottom: 0, width: 32 },
  open: { flex: 1 },
  pill: { position: 'absolute', alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 4, padding: 4, borderRadius: 26, borderWidth: StyleSheet.hairlineWidth },
  button: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  rule: { width: 1, height: 20 }
})
