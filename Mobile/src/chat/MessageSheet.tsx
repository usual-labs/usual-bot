/**
 * What touching and holding a message brings up: reactions over what you can do to it. The choices
 * and their words are the web's menu (`messageMenu`), with Select Text for picking words, which a
 * finger can't do in the chat itself.
 */
import * as Clipboard from 'expo-clipboard'
import * as Haptics from 'expo-haptics'
import { useState } from 'react'
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { announce } from '@/components/announce'
import { type MenuEntry, tidy } from '@/components/menu'
import { type MessageActions, messageMenu, moreReactions, quickReactions } from '@/features/thread/messageActions'
import { dateText } from '@/features/thread/dateLabels'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import { readAloudModel } from '@/model/voice/readAloud'
import { watch } from '@/model/watch/watch'
import { PlainButton } from '../Controls'
import { openSheet } from '../kit/pages'
import { PageScroll } from '../kit/rows'
import { icon, symbolOf } from '../kit/symbols'
import { Symbol } from '../Symbol'
import { useTheme } from '../theme'
import { useLetters } from './size'
import { Text as Markdown } from './Words'

export interface Held {
  item: TranscriptItem
  /** The words Copy takes. */
  text: string
  /** Markdown, which a Bot writes; what you wrote is plain. */
  isMarkdown: boolean
  /** Which message Read Aloud reads; none for what isn't read. */
  readingKey: string | null
}

/** Once the sheet has gone: what a choice opens would be over it otherwise. */
const afterSheet = 380

/** `more`: what the thing you held adds, such as a table's Copy and Expand. */
export function holdMessage(actions: MessageActions, held: Held, more: readonly MenuEntry[] = []) {
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
  watch('message.held', { kind: held.item.content.kind })
  openSheet({ title: 'Message', name: 'message', render: (close) => <MessageSheet actions={actions} held={held} more={more} close={close} /> }, true)
}

function selectText(actions: MessageActions, { item, text, isMarkdown }: Held) {
  openSheet({
    title: 'Select Text',
    name: 'select_text',
    render: (close) => (
      <SelectText
        text={text}
        isMarkdown={isMarkdown}
        quote={(words) => {
          close()
          setTimeout(() => actions.quote(item, words), afterSheet)
        }}
      />
    )
  })
}

export function MessageSheet({ actions, held, more, close }: { actions: MessageActions; held: Held; more: readonly MenuEntry[]; close: () => void }) {
  const theme = useTheme()
  const { item, text, readingKey } = held
  const [showsAll, setShowsAll] = useState(false)
  const isReading = readingKey !== null && readAloudModel.key === readingKey
  const then = (run: () => void) => {
    close()
    setTimeout(run, afterSheet)
  }
  const state = {
    item,
    text,
    readsAloud: readingKey !== null,
    isReading,
    selection: '',
    copy: () => void Clipboard.setStringAsync(text).then(() => announce('Copied')),
    readAloud: () => (isReading ? readAloudModel.stop() : readAloudModel.read(text, readingKey!)),
    pickReaction: () => undefined
  }
  // The sheet has reactions of its own.
  const entries = tidy(messageMenu(actions, state, true).filter((entry) => entry.kind !== 'palette'))
  const copy = entries.findIndex((entry) => entry.kind === 'item' && entry.label === 'Copy')
  entries.splice(copy + 1, 0, { kind: 'item', label: 'Select Text', icon: icon('selection.pin.in.out'), onSelect: () => selectText(actions, held) })
  const groups: MenuEntry[][] = more.length > 0 ? [[...more], []] : [[]]
  for (const entry of entries) {
    if (entry.kind === 'separator') groups.push([])
    else groups.at(-1)!.push(entry)
  }
  const mine = item.reactions.find((reaction) => !reaction.byAgent)?.emoji
  const all = [...quickReactions, ...moreReactions]
  // Yours shows without looking for it.
  const shown = showsAll ? all : [...new Set([...(mine && !all.slice(0, 11).includes(mine) ? [mine] : []), ...all])].slice(0, 11)
  return (
    <View style={styles.sheet}>
      {actions.canReact(item) && (
        <View style={styles.emojis}>
          {shown.map((emoji) => (
            <View key={emoji} style={styles.column}>
              <Pressable
                onPress={() => {
                  void Haptics.selectionAsync()
                  actions.react(emoji, item)
                  close()
                }}
                accessibilityRole="button"
                accessibilityLabel={emoji}
                accessibilityState={{ selected: emoji === mine }}
                style={({ pressed }) => [styles.emoji, { backgroundColor: emoji === mine ? theme.accent : pressed ? theme.selection : theme.group }]}
              >
                <Text style={styles.face}>{emoji}</Text>
              </Pressable>
            </View>
          ))}
          {!showsAll && (
            <View style={styles.column}>
              <PlainButton onPress={() => setShowsAll(true)} accessibilityRole="button" accessibilityLabel="More Reactions" style={[styles.emoji, { backgroundColor: theme.group }]}>
                <Symbol name="plus" size={20} color={theme.secondary} />
              </PlainButton>
            </View>
          )}
        </View>
      )}
      {groups.map((group, index) => (
        <View key={index} style={[styles.group, { backgroundColor: theme.group }]}>
          {group.map((entry, place) =>
            entry.kind === 'note' ? (
              <Text key={place} style={[styles.note, { color: theme.secondary }]}>
                {entry.label}
              </Text>
            ) : entry.kind === 'item' ? (
              <Pressable
                key={place}
                disabled={entry.disabled}
                onPress={() => then(entry.onSelect)}
                accessibilityRole="button"
                accessibilityState={{ disabled: entry.disabled }}
                style={({ pressed }) => [styles.choice, pressed && { backgroundColor: theme.selection }, entry.disabled && styles.off]}
              >
                {place > 0 && <View style={[styles.between, { backgroundColor: theme.border }]} />}
                <View style={styles.icon}>{entry.icon && <Symbol name={symbolOf(entry.icon)!} size={20} color={entry.destructive ? theme.danger : theme.ink} />}</View>
                <Text style={{ flex: 1, fontSize: 17, color: entry.destructive ? theme.danger : theme.ink }}>{entry.label}</Text>
              </Pressable>
            ) : null
          )}
        </View>
      ))}
      {item.date !== null && <Text style={{ color: theme.secondary, fontSize: 13, textAlign: 'center' }}>{dateText(new Date(item.date))}</Text>}
    </View>
  )
}

function SelectText({ text, isMarkdown, quote }: { text: string; isMarkdown: boolean; quote: (words: string) => void }) {
  const theme = useTheme()
  const letters = useLetters()
  return (
    <PageScroll>
      {isMarkdown ? (
        <Markdown text={text} selects quote={quote} />
      ) : (
        <TextInput value={text} editable={false} multiline scrollEnabled={false} style={{ fontSize: letters.size, lineHeight: letters.line, color: theme.ink }} />
      )}
    </PageScroll>
  )
}

const styles = StyleSheet.create({
  sheet: { gap: 14, padding: 16, paddingTop: 26, paddingBottom: 34 },
  emojis: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 10 },
  // Six across on every iPhone, so eleven and the plus fill two rows, and a short last row keeps its columns.
  column: { width: '16.66%', alignItems: 'center' },
  // Both, or the height keeps the width it had before its limit.
  emoji: { width: '90%', maxWidth: 48, maxHeight: 48, aspectRatio: 1, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  face: { fontSize: 26 },
  group: { borderRadius: 22, borderCurve: 'continuous', overflow: 'hidden' },
  choice: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16 },
  icon: { width: 24, alignItems: 'center' },
  between: { position: 'absolute', top: 0, left: 54, right: 0, height: StyleSheet.hairlineWidth },
  off: { opacity: 0.4 },
  note: { fontSize: 14, lineHeight: 19, paddingHorizontal: 18, paddingBottom: 14 }
})
