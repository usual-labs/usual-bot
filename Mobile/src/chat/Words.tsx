/**
 * A Bot's words: Markdown, drawn by iOS's own text, with what a tap opens in it: links, pictures,
 * and the dates, addresses, numbers and paths it names. Its tables have tools of their own.
 */
import * as Clipboard from 'expo-clipboard'
import { memo, useCallback, useContext, useMemo } from 'react'
import { ActivityIndicator, Linking, StyleSheet, View } from 'react-native'
import { EnrichedMarkdownText, type MarkdownRenderers } from 'react-native-enriched-markdown'
import { announce } from '@/components/announce'
import type { MenuEntry } from '@/components/menu'
import { isContainer, isJSONLanguage, jsonTree } from '@/features/thread/jsonTree'
import { fileName } from '@/features/thread/mediaSource'
import { decodedPath, safeLink } from '@/features/thread/textLinks'
import { copiedPath, type DetectedItem, detectedEvent, dialled, mapsURL } from '@/model/chat/detectedText'
import { native as parts } from '../../modules/phone-parts'
import { pictureOf } from '../files/pictureOf'
import { Picture } from '../files/Picture'
import { Files, type FileSource } from '../files/source'
import { sayProblem } from '../kit/dialogs'
import { showSheet } from '../kit/Menu'
import { icon } from '../kit/symbols'
import { openFile } from '../navigation'
import { useTheme } from '../theme'
import { Diagram } from './Diagram'
import { JSONBlock } from './JSONBlock'
import { markdownStyle } from './markdownStyle'
import { phoneMath } from './math'
import { Table } from './Table'
import { piecesOf } from './tables'

const none: readonly DetectedItem[] = []

/** What Markdown itself doesn't draw. A picture from the web is a link to it: showing it would tell that site you read this. */
const renderers: MarkdownRenderers = {
  image: ({ url }) => (url.startsWith('/') ? <Picture path={decodedPath(url)} /> : undefined),
  code: ({ language, code, isComplete }) => {
    if (!isComplete) return undefined
    if (language.toLowerCase() === 'mermaid') return <Diagram source={code} />
    if (!isJSONLanguage(language)) return undefined
    const tree = jsonTree(code)
    return tree && isContainer(tree) ? <JSONBlock code={code} tree={tree} /> : undefined
  }
}

export const Words = memo(function Words({ text, items = none, isWriting = false }: { text: string; items?: readonly DetectedItem[]; isWriting?: boolean }) {
  const pieces = useMemo(() => piecesOf(phoneMath(withoutWebPictures(text))), [text])
  return pieces.map((piece, index) => (piece.kind === 'words' ? <Text key={index} text={piece.text} items={items} isWriting={isWriting} /> : <Table key={index} table={piece.table} items={items} />))
})

/** `![alt](https://…)` as a link to open. */
function withoutWebPictures(markdown: string): string {
  return markdown.includes('](http') ? markdown.replace(/!\[([^\]\n]*)\]\((https?:\/\/[^)\s]+)[^)]*\)/g, (_, words: string, url: string) => `[${words || 'Picture'}](${url})`) : markdown
}

/** Markdown as it is. `selects`: its words can be picked, and `quote` answers what you pick. */
export function Text({ text, items = none, isWriting = false, selects = false, quote }: { text: string; items?: readonly DetectedItem[]; isWriting?: boolean; selects?: boolean; quote?: (words: string) => void }) {
  const theme = useTheme()
  const source = useContext(Files)
  const found = useMemo(() => recognised(items), [items])
  const style = useMemo(() => {
    const base = markdownStyle(theme)
    // Quiet, in the words' own colour: a reply full of dates doesn't read as a page of links.
    return found ? { ...base, linkVariants: { [`^(?:${found.words})$`]: { color: theme.ink, underline: true } } } : base
  }, [theme, found])
  const press = useCallback(
    ({ url }: { url: string }) => {
      const item = found?.byWords.get(url)
      if (item) return showDetected(item, source)
      const link = safeLink(url)
      if (link) void Linking.openURL(link)
      else if (url.startsWith('/') && source) openFile(source, decodedPath(url))
    },
    [found, source]
  )
  const resolve = useCallback(async ({ url }: { url: string }) => (url.startsWith('/') && source ? pictureOf(source, decodedPath(url)) : { uri: '' }), [source])
  return (
    <EnrichedMarkdownText
      markdown={text}
      markdownStyle={style}
      flavor="github"
      selectable={selects}
      enableLinkPreview={selects}
      enableTaskListItemToggle={false}
      enableBlockContextMenu={selects}
      streamingAnimation={isWriting}
      onLinkPress={press}
      linkRecognition={found?.recognition}
      renderers={renderers}
      resolveImageSource={resolve}
      contextMenuItems={quote ? [{ text: 'Reply', icon: 'arrowshape.turn.up.left', onPress: ({ text: words }) => quote(words) }] : undefined}
    />
  )
}

// MARK: What a tap on a date, an address, a number or a path does

const escaped = (words: string) => words.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')

function recognised(items: readonly DetectedItem[]) {
  if (items.length === 0) return null
  const byWords = new Map<string, DetectedItem>()
  for (const item of items) for (const words of [item.text, item.text.replaceAll('\n', ' ')]) byWords.set(words, byWords.get(words) ?? item)
  // Longest first, so a day doesn't take the start of a date with a time.
  const words = [...byWords.keys()].sort((a, b) => b.length - a.length).map(escaped).join('|')
  return { byWords, words, recognition: { text: new RegExp(`(?<![\\p{L}\\p{N}_/~])(?:${words})(?![\\p{L}\\p{N}_/~])`, 'u') } }
}

const copy = (words: string) => void Clipboard.setStringAsync(words).then(() => announce('Copied'))

export function showDetected(item: DetectedItem, source: FileSource | null) {
  const { kind, text } = item
  const entries: MenuEntry[] = []
  const add = (label: string, symbol: string, onSelect: () => void) => entries.push({ kind: 'item', label, icon: icon(symbol), onSelect })
  if (kind.type === 'date') {
    const event = detectedEvent(item)
    if (event) {
      add('Add to Calendar', 'calendar.badge.plus', () => {
        parts?.addEvent({ title: event.title, start: event.start.getTime(), end: event.end.getTime(), isAllDay: event.allDay }).catch((error: unknown) => sayProblem('Calendar didn’t open', error))
      })
    }
    add('Copy', 'doc.on.doc', () => copy(text))
  } else if (kind.type === 'address') {
    add('Open in Maps', 'map', () => void Linking.openURL(mapsURL(text)))
    add('Copy Address', 'doc.on.doc', () => copy(text))
  } else if (kind.type === 'phone') {
    add('Call', 'phone', () => void Linking.openURL(`tel:${dialled(kind.number)}`))
    add('Copy Phone Number', 'doc.on.doc', () => copy(text))
  } else {
    const path = copiedPath(kind.path)
    // A folder on the gateway has nothing to show here.
    if (source && !source.isDemo && !path.endsWith('/') && /\.[A-Za-z0-9]{1,8}$/.test(fileName(path))) add('Open', 'doc', () => openFile(source, path))
    add('Copy Path', 'doc.on.doc', () => copy(path))
  }
  showSheet(entries, text)
}

export const Waiting = () => (
  <View style={styles.waiting}>
    <ActivityIndicator />
  </View>
)

const styles = StyleSheet.create({ waiting: { height: 120, alignItems: 'center', justifyContent: 'center' } })
