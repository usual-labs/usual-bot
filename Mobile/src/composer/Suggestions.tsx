/** What matches the `/` or `@` you're typing, over the box: skills and commands, or a room's members. */
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { type Suggestion, suggestionId } from '@/features/composer/slash'
import { BotAvatar } from '../kit/Avatar'
import { Symbol } from '../Symbol'
import { useTheme } from '../theme'

const rowHeight = 44
/** With the keyboard up there's no room for more; the rest scroll. */
const visibleRows = 5

export function Suggestions({ items, pick }: { items: Suggestion[]; pick: (item: Suggestion) => void }) {
  const theme = useTheme()
  return (
    <ScrollView style={[styles.list, { backgroundColor: theme.floating, borderColor: theme.border }]} keyboardShouldPersistTaps="always" accessibilityLabel={items[0]?.kind === 'mention' ? 'Room members' : 'Skills and commands'}>
      {items.map((item) => {
        const [title, detail] = item.kind === 'command' ? [item.command.name, item.command.description] : [item.mention.name, `@${item.mention.id}`]
        return (
          <Pressable key={suggestionId(item)} onPress={() => pick(item)} accessibilityRole="button" accessibilityLabel={`${item.kind === 'mention' ? 'Mention' : item.command.kind === 'skill' ? 'Skill' : 'Command'} ${title}. ${detail}`} style={({ pressed }) => [styles.row, pressed && { backgroundColor: theme.selection }]}>
            {item.kind === 'command' ? <Symbol name={item.command.kind === 'skill' ? 'sparkles' : 'command'} size={16} color={theme.secondary} /> : item.mention.contact ? <BotAvatar contact={item.mention.contact} size={26} showsStatus={false} /> : <View style={{ width: 26 }} />}
            <Text style={{ color: theme.ink, fontSize: 16, fontWeight: '600' }} numberOfLines={1}>
              {title}
            </Text>
            <Text style={{ flexShrink: 1, color: theme.secondary, fontSize: 15 }} numberOfLines={1}>
              {detail}
            </Text>
          </Pressable>
        )
      })}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  list: { flexGrow: 0, maxHeight: visibleRows * rowHeight + 10, borderWidth: 1, borderRadius: 20, borderCurve: 'continuous', padding: 4, marginBottom: 8 },
  row: { minHeight: rowHeight, flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 14, paddingHorizontal: 12 }
})
