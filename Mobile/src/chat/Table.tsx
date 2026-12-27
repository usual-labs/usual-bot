/** A reply's table, and what you can do to it: sort by a column, copy it, or see it at full size. */
import * as Clipboard from 'expo-clipboard'
import { useState } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { announce } from '@/components/announce'
import { type MenuEntry, separator } from '@/components/menu'
import { columnName, sortedOrder, tableCSV, tableMarkdown, type TableModel, type TableSort } from '@/features/thread/tableTools'
import type { DetectedItem } from '@/model/chat/detectedText'
import { Menu } from '../kit/Menu'
import { openSheet } from '../kit/pages'
import { PageScroll } from '../kit/rows'
import { icon } from '../kit/symbols'
import { Symbol } from '../Symbol'
import { useTheme } from '../theme'
import { Text } from './Words'

export function Table({ table, items, isFull = false }: { table: TableModel; items?: readonly DetectedItem[]; isFull?: boolean }) {
  const theme = useTheme()
  const [sort, setSort] = useState<TableSort | null>(null)
  const order = sortedOrder(table, sort)
  const written = tableMarkdown(table, order)
  const copy = (words: string) => void Clipboard.setStringAsync(words).then(() => announce('Copied the table'))
  const sorting: MenuEntry[] = [
    ...table.header.map((_, column): MenuEntry => {
      const current = sort?.column === column ? sort : null
      return { kind: 'item', label: columnName(table, column), icon: current ? icon(current.ascending ? 'chevron.up' : 'chevron.down') : undefined, checked: current !== null, onSelect: () => setSort({ column, ascending: !(current?.ascending ?? false) }) }
    }),
    ...(sort ? [separator, { kind: 'item', label: 'Original Order', onSelect: () => setSort(null) } as const] : [])
  ]
  const copying: MenuEntry[] = [
    { kind: 'item', label: 'Copy as Markdown', onSelect: () => copy(written) },
    { kind: 'item', label: 'Copy as CSV', onSelect: () => copy(tableCSV(table, order)) }
  ]
  const tool = (symbol: string) => (
    <View style={styles.tool}>
      <Symbol name={symbol} size={16} color={theme.secondary} />
    </View>
  )
  return (
    <View>
      <Text text={written} items={items} selects={isFull} />
      <View style={styles.tools}>
        <Menu entries={sorting} label="Sort">
          {tool('arrow.up.arrow.down')}
        </Menu>
        <Menu entries={copying} label="Copy Table">
          {tool('doc.on.doc')}
        </Menu>
        {!isFull && (
          <Pressable accessibilityRole="button" accessibilityLabel="Open Full Size" onPress={() => openSheet({ title: 'Table', name: 'table', render: () => <PageScroll><Table table={table} items={items} isFull /></PageScroll> })}>
            {tool('arrow.up.left.and.arrow.down.right')}
          </Pressable>
        )}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  tools: { flexDirection: 'row', justifyContent: 'flex-end' },
  tool: { width: 40, height: 32, alignItems: 'center', justifyContent: 'center' }
})
