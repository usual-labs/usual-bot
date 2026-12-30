/** JSON in a reply: a tree you open and close, or the code as written. */
import * as Clipboard from 'expo-clipboard'
import { useState } from 'react'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { announce } from '@/components/announce'
import { initiallyOpen, isContainer, type JSONNode, jsonRows, opener, summary } from '@/features/thread/jsonTree'
import { PlainButton } from '../Controls'
import { asTallAsInside } from '../kit/rows'
import { Symbol } from '../Symbol'
import { useTheme } from '../theme'

export function JSONBlock({ code, tree }: { code: string; tree: JSONNode }) {
  const theme = useTheme()
  const [showsTree, setShowsTree] = useState(false)
  const [open, setOpen] = useState(() => initiallyOpen(tree))
  const toggle = (id: string) => setOpen((now) => (now.has(id) ? new Set([...now].filter((other) => other !== id)) : new Set([...now, id])))
  return (
    <CodeFrame title="json" code={code} other={{ title: showsTree ? 'Show Code' : 'Show Tree', run: () => setShowsTree(!showsTree) }}>
      {showsTree ? (
        jsonRows(tree, open).map((row) => {
          const opens = isContainer(row.node)
          const isOpen = open.has(row.id)
          return (
            <PlainButton key={row.id} disabled={!opens} onPress={() => toggle(row.id)} accessibilityRole={opens ? 'button' : 'text'} accessibilityState={opens ? { expanded: isOpen } : undefined} style={[styles.row, { paddingLeft: row.depth * 14 }]}>
              <View style={styles.arrow}>{opens && <Symbol name={isOpen ? 'chevron.down' : 'chevron.right'} size={10} color={theme.secondary} />}</View>
              <Text style={[styles.code, { color: theme.ink }]}>
                {row.label !== null && <Text style={{ color: theme.secondary }}>{row.label}: </Text>}
                {isOpen ? opener(row.node) : summary(row.node)}
              </Text>
            </PlainButton>
          )
        })
      ) : (
        <Text style={[styles.code, { color: theme.ink }]}>{code.trimEnd()}</Text>
      )}
    </CodeFrame>
  )
}

/** Code with its language over it, Copy, and another way to see it. Long lines scroll across. */
export function CodeFrame({ title, code, other, children }: { title: string; code: string; other?: { title: string; run: () => void }; children: React.ReactNode }) {
  const theme = useTheme()
  const tool = { color: theme.secondary, fontSize: 13, fontWeight: '500' } as const
  return (
    <View style={[styles.frame, { backgroundColor: theme.codeFill, borderColor: theme.border }]}>
      <View style={styles.bar}>
        <Text style={{ flex: 1, color: theme.secondary, fontSize: 13 }}>{title}</Text>
        {other && (
          <PlainButton onPress={other.run} accessibilityRole="button" hitSlop={10}>
            <Text style={tool}>{other.title}</Text>
          </PlainButton>
        )}
        <PlainButton onPress={() => void Clipboard.setStringAsync(code).then(() => announce('Copied'))} accessibilityRole="button" accessibilityLabel="Copy code" hitSlop={10}>
          <Text style={tool}>Copy</Text>
        </PlainButton>
      </View>
      <ScrollView horizontal style={asTallAsInside} contentContainerStyle={styles.inside} showsHorizontalScrollIndicator={false}>
        <View>{children}</View>
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  frame: { borderWidth: 1, borderRadius: 12, overflow: 'hidden', marginBottom: 8 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingHorizontal: 12, height: 36 },
  inside: { paddingHorizontal: 12, paddingBottom: 12, minWidth: '100%' },
  code: { fontFamily: 'Menlo', fontSize: 13, lineHeight: 19 },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 26 },
  arrow: { width: 16 }
})
