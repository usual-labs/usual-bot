import '../src/phone/globals'
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { PixelRatio, StyleSheet } from 'react-native'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { getByGestureTestId } from 'react-native-gesture-handler/jest-utils'
import * as Clipboard from 'expo-clipboard'
import type { MenuEntry } from '@/components/menu'
import { Hold } from '../src/chat/hold'
import { linkLook } from '../src/chat/linkLook'
import { runsOf } from '../src/chat/runs'
import { Swipes } from '../src/chat/Swipes'
import { Table } from '../src/chat/Table'
import { columnsOf, fitted, openingZoom, openWidths, replyWidths } from '../src/chat/tableLayout'
import { piecesOf } from '../src/chat/tables'
import { linksIn } from '../src/chat/Words'
import { lightTheme } from '../src/theme'

const sum = (widths: number[]) => widths.reduce((total, width) => total + width, 0)

describe('a cell’s words', () => {
  it('are read in their looks', () => {
    expect(runsOf('**12** ms, `a|b`, [docs](https://a.example/x) and ~~old~~ *new*')).toEqual([
      { text: '12', isBold: true },
      { text: ' ms, ' },
      { text: 'a|b', isCode: true },
      { text: ', ' },
      { text: 'docs', href: 'https://a.example/x' },
      { text: ' and ' },
      { text: 'old', isStruck: true },
      { text: ' ' },
      { text: 'new', isItalic: true }
    ])
  })

  it('keep what only looks like Markdown', () => {
    for (const words of ['snake_case_name', '2 * 3 * 4', 'a ** b', '5 < 6', 'a__b__c']) expect(runsOf(words)!.map(({ text }) => text).join('')).toBe(words)
    expect(runsOf('\\$5 \\| \\*')).toEqual([{ text: '$5 | *' }])
    expect(runsOf('one<br>two')).toEqual([{ text: 'one\ntwo' }])
  })

  it('leave a formula and a picture to the reply’s own view', () => {
    expect(runsOf('$x^2$')).toBeNull()
    expect(runsOf('![a](/tmp/a.png)')).toBeNull()
    expect(runsOf('\\$5 to \\$10')).not.toBeNull()
  })
})

describe('a table’s columns', () => {
  const columns = (lines: number[], words = lines) => ({ lines, words })

  it('take their own width where that fits', () => {
    expect(replyWidths(columns([80, 120]), 300)).toEqual({ widths: [80, 120], scrolls: false })
  })

  it('wrap to the room there is, the narrow ones left alone', () => {
    const { widths, scrolls } = replyWidths(columns([60, 400, 300], [60, 90, 80]), 300)
    expect(scrolls).toBe(false)
    expect(widths[0]).toBe(60)
    expect(sum(widths)).toBe(300)
  })

  it('scroll sideways when they’d be too narrow to read, one long cell wrapping', () => {
    expect(replyWidths(columns([100, 100, 100, 900]), 300)).toEqual({ widths: [100, 100, 100, 280], scrolls: true })
  })

  it('never cut a word in a reply: the others wrap, and past that it scrolls', () => {
    expect(replyWidths(columns([200, 500], [140, 90]), 240)).toEqual({ widths: [140, 100], scrolls: false })
    expect(replyWidths(columns([200, 500], [160, 90]), 240)).toEqual({ widths: [200, 280], scrolls: true })
  })

  it('never cut a word opened full, and leave the others less instead', () => {
    expect(fitted([200, 500], [180, 90], 300)).toEqual([180, 120])
    expect(openWidths(columns([200, 500], [180, 90]), 300)).toEqual({ widths: [180, 120], scrolls: false })
    expect(openWidths(columns([200, 500], [180, 190]), 300).scrolls).toBe(true)
  })

  it('open at the largest size whose words are all on the screen', () => {
    const at = (zoom: number) => columns([0], [100 * (zoom + 1)])
    expect(openingZoom(2, 300, at)).toBe(2)
    expect(openingZoom(2, 250, at)).toBe(1)
    expect(openingZoom(2, 50, at)).toBe(0)
  })

  it('keep room between them and beside a name for its arrow', () => {
    expect(columnsOf(2, [[10, 10], [10, 10], [30, 8], [5, 5]], 14)).toEqual({ lines: [47, 25], words: [41, 25] })
  })
})

describe('on its card', () => {
  const { table } = piecesOf('| Name | Cost |\n| --- | ---: |\n| Tea | $12 |\n| Milk | $3 |\n| Rice | $1,200 |')[0] as { kind: 'table'; table: Parameters<typeof Table>[0]['table'] }
  const names = () => screen.getAllByLabelText(/^Name: /).map(({ props }) => props.accessibilityLabel)
  let held: MenuEntry[] = []

  beforeEach(async () => {
    held = []
    await render(
      <Hold.Provider value={(more) => (held = more ?? [])}>
        <Table table={table} room={300} />
      </Hold.Provider>
    )
  })

  it('is sorted by a tap on a column’s name, the other way by the next, and as written by the third', async () => {
    expect(names()).toEqual(['Name: Tea', 'Name: Milk', 'Name: Rice'])
    await fireEvent.press(screen.getByLabelText('Cost'))
    expect(names()).toEqual(['Name: Milk', 'Name: Tea', 'Name: Rice'])
    expect(screen.getByLabelText('Cost').props.accessibilityValue).toEqual({ text: 'Sorted ascending' })
    await fireEvent.press(screen.getByLabelText('Cost'))
    expect(names()).toEqual(['Name: Rice', 'Name: Tea', 'Name: Milk'])
    await fireEvent.press(screen.getByLabelText('Cost'))
    expect(names()).toEqual(['Name: Tea', 'Name: Milk', 'Name: Rice'])
  })

  it('is copied as it’s sorted, from its button and from a hold', async () => {
    const copy = jest.fn().mockResolvedValue(true)
    Object.assign(Clipboard, { setStringAsync: copy })
    await fireEvent.press(screen.getByLabelText('Cost'))
    await fireEvent.press(screen.getByLabelText('Copy Table'))
    expect(copy).toHaveBeenLastCalledWith('| Name | Cost |\n| --- | ---: |\n| Milk | $3 |\n| Tea | $12 |\n| Rice | $1,200 |')
    await fireEvent(screen.getByLabelText('Table'), 'longPress')
    expect(held.map((entry) => entry.kind === 'item' && entry.label)).toEqual(['Copy Table', 'Expand'])
    await act(async () => held[0]!.kind === 'item' && held[0]!.onSelect())
    expect(copy).toHaveBeenCalledTimes(2)
  })
})

describe('wider than its message', () => {
  const swipeOf = (id: string) => getByGestureTestId(id) as unknown as { handlerTag: number; config: { enabled?: boolean }; gestureRelations: { blocksHandlers: number[] } }

  it('scrolls before its message takes the swipe, until all of it fits', async () => {
    const wide = `${'A long cell of words '.repeat(6)}|`.repeat(5)
    const { table } = piecesOf(`|${'Name|'.repeat(5)}\n|${'---|'.repeat(5)}\n|${wide}`)[0] as { kind: 'table'; table: Parameters<typeof Table>[0]['table'] }
    await render(
      <GestureHandlerRootView>
        <Swipes onReply={() => {}} time={null}>
          <Table table={table} room={300} />
        </Swipes>
      </GestureHandlerRootView>
    )
    expect(swipeOf('sideways').gestureRelations.blocksHandlers).toEqual([swipeOf('reply').handlerTag])
    const scroll = () => screen.getByTestId('sideways')
    await fireEvent(scroll(), 'layout', { nativeEvent: { layout: { width: 272 } } })
    await fireEvent(scroll(), 'contentSizeChange', 900, 100)
    expect(scroll().props.scrollEnabled).toBe(true)
    await fireEvent(scroll(), 'contentSizeChange', 272, 100)
    expect(scroll().props.scrollEnabled).toBe(false)
    expect(swipeOf('sideways').config.enabled).toBe(false)
  })
})

describe('at another text size of iOS’s', () => {
  it('keeps the room a column’s name was measured with', async () => {
    const scale = jest.spyOn(PixelRatio, 'getFontScale').mockReturnValue(0.823)
    const { table } = piecesOf('| Trip | Amount |\n| --- | --- |\n| 1 | €9 |')[0] as { kind: 'table'; table: Parameters<typeof Table>[0]['table'] }
    await render(<Table table={table} room={300} />)
    const name = screen.getByLabelText('Trip')
    const { width, paddingRight } = StyleSheet.flatten(name.props.style)
    const arrow = StyleSheet.flatten((name.children[1] as typeof name).props.style).width
    expect(width - paddingRight - arrow).toBeGreaterThanOrEqual('Trip'.length * 18 * 0.823 * 0.55)
    scale.mockRestore()
  })
})

describe('a link in a reply', () => {
  const look = (url: string, words = url) => linkLook(url, words, new Map(), lightTheme)

  it('is a short label with its kind', () => {
    expect(look('https://github.com/usual-labs/usual-bot/pull/128')).toMatchObject({ label: '#128', symbol: 'arrow.triangle.pull', isBold: true, spoken: 'Pull request' })
    expect(look('https://www.docs.example.com/write/')).toMatchObject({ label: 'docs.example.com/write', symbol: 'globe' })
    expect(look('https://docs.example.com/write', 'the guide')).toMatchObject({ label: 'the guide' })
    expect(look('mailto:someone@example.com')).toBeNull()
  })

  it('is found by its address, with the words it has', () => {
    const links = linksIn('See [**the** guide](https://a.example/g), https://b.example/x. and ![no](https://c.example/p.png), [one](https://d.example) [two](https://d.example)')
    expect([...links]).toEqual([
      ['https://a.example/g', 'the guide'],
      ['https://b.example/x', 'https://b.example/x'],
      ['https://d.example', null]
    ])
  })
})
