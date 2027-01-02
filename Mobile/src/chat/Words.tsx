/**
 * A Bot's words: Markdown, drawn by iOS's own text, with what a tap opens in it: links, pictures,
 * and the dates, addresses, numbers and paths it names. A link is an icon and a short label (`linkLook.ts`).
 */
import * as Clipboard from 'expo-clipboard'
import { memo, useCallback, useContext, useMemo } from 'react'
import { Linking } from 'react-native'
import { EnrichedMarkdownText, type MarkdownRenderers } from 'react-native-enriched-markdown'
import { announce } from '@/components/announce'
import type { MenuEntry } from '@/components/menu'
import { isContainer, isJSONLanguage, jsonTree } from '@/features/thread/jsonTree'
import { fileName } from '@/features/thread/mediaSource'
import { decodedPath, safeLink } from '@/features/thread/textLinks'
import { longestLinkLabel } from '@/model/chat/inlineLink'
import { appLinkParts } from '@/model/links/appLink'
import { copiedPath, type DetectedItem, detectedEvent, dialled, mapsURL } from '@/model/chat/detectedText'
import type { ShadeFade } from '@/model/settings/labs'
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
import { foundLook, markFound, useFound } from './found'
import { useHold } from './hold'
import { JSONBlock } from './JSONBlock'
import { holdLink, linkLook, openLink, useLinkIcons, useLinkStates } from './linkLook'
import { markdownStyle } from './markdownStyle'
import { phoneMath } from './math'
import { fadedInk, type Shaded, useMoreContrast } from './shade'
import { type Letters, useLetters } from './size'
import { Table } from './Table'
import { piecesOf } from './tables'

const none: readonly DetectedItem[] = []
const marks = { highlight: true }
/** A labelled link among the words: no shape of its own. */
const pill = { underline: true, pill: { paddingHorizontal: 0, paddingVertical: 0, borderRadius: 0, borderWidth: 0 } }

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

/** `markdown` as the phone draws it: words, and the tables among them. */
export const wordsAndTables = (markdown: string) => piecesOf(phoneMath(withAppLinks(withoutWebPictures(markdown))))

export const Words = memo(function Words({ text }: { text: string }) {
  const pieces = useMemo(() => wordsAndTables(text), [text])
  return pieces.map((piece, index) => (piece.kind === 'words' ? <Text key={index} text={piece.text} /> : <Table key={index} table={piece.table} />))
})

/** `![alt](https://…)` as a link to open. */
function withoutWebPictures(markdown: string): string {
  return markdown.includes('](http') ? markdown.replace(/!\[([^\]\n]*)\]\((https?:\/\/[^)\s]+)[^)]*\)/g, (_, words: string, url: string) => `[${words || 'Picture'}](${url})`) : markdown
}

/** Links to the app itself, written out, as Markdown makes links only of web addresses. Code and what's a link already stay. */
export function withAppLinks(markdown: string): string {
  if (!/usualbot(?:desktop)?:\/\//i.test(markdown)) return markdown
  return markdown.replace(/(`+)[\s\S]*?\1|\]\([^)]*\)|<[^>\s]+>|\busualbot(?:desktop)?:\/\/[^\s<>"'`)\]]+/gi, (found) => (/^usualbot/i.test(found) ? appLinkParts(found).map(({ text, isLink }) => (isLink ? `<${text}>` : text)).join('') : found))
}

const linkPattern = /(!?)\[((?:[^[\]]|\[[^\]]*\])*)\]\(\s*<?([^)\s>]+)>?(?:\s+["'][^)]*["'])?\s*\)|<(https?:\/\/[^>\s]+)>|\b(https?:\/\/[^\s<>"'`]+[^\s<>"'`.,;:!?)\]}*_~])/gi

/** The web links in `markdown`, by address, with the words each has. Several with one address and words of their own keep them. */
export function linksIn(markdown: string): Map<string, string | null> {
  const found = new Map<string, string | null>()
  if (!markdown.includes('://')) return found
  for (const [, picture, words, to, inAngles, bare] of markdown.matchAll(linkPattern)) {
    const url = to ?? inAngles ?? bare
    if (picture || !url || !/^https?:/i.test(url)) continue
    const written = words === undefined ? url : words.replace(/(\*\*|__|~~|[*`])/g, '')
    found.set(url, found.has(url) && found.get(url) !== written ? null : written)
  }
  return found
}

/** Markdown as it is. `selects`: its words can be picked, and `quote` answers what you pick. `shaded`: the same words with shades. */
export function Text({ text, shaded, items = none, selects = false, quote, letters: own }: { text: string; shaded?: Shaded & { fade: ShadeFade }; items?: readonly DetectedItem[]; selects?: boolean; quote?: (words: string) => void; /** Its size, where that isn't the chat's. */ letters?: Letters }) {
  const theme = useTheme()
  const chosen = useLetters()
  const letters = own ?? chosen
  const source = useContext(Files)
  const { onLongPress: hold } = useHold()
  const found = useMemo(() => recognised(items), [items])
  // Picking words, you get the ones the reply wrote.
  const links = useMemo(() => (selects ? new Map<string, string | null>() : linksIn(text)), [text, selects])
  const states = useLinkStates(links.size === 0 ? '' : text)
  const icons = useLinkIcons()
  const mark = useFound()
  const moreContrast = useMoreContrast(shaded !== undefined)
  // The view has one colour for marks, and while Find is open its phrase has it.
  const shade = mark || !shaded ? null : { ...shaded, color: fadedInk(theme, shaded.fade, moreContrast) }
  const fade = shade?.color
  const looks = [...links].flatMap(([url, words]) => {
    const look = linkLook(url, words ?? '…', states, theme)
    // One piece doesn't wrap, so a link on many words stays among them.
    return look && look.label.length <= longestLinkLabel ? [{ url, label: words === null ? undefined : look.label, iconUri: icons.file(look.symbol, look.isBold) ?? undefined, iconTintColor: shade?.links.has(url) && (look.color === theme.ink || look.color === theme.secondary) ? shade.color : look.color }] : []
  })
  const looksKey = JSON.stringify(looks)
  const labelled = useMemo(() => {
    if (looks.length === 0) return null
    const addresses = (isFaded: boolean) => looks.flatMap(({ url }) => ((shade?.links.has(url) ?? false) === isFaded ? [escaped(url)] : [])).join('|')
    return { addresses: addresses(false), faded: addresses(true), content: Object.fromEntries(looks.map(({ url, ...look }) => [url, look])) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [looksKey, shade?.links])
  const style = useMemo(
    () => ({
      ...markdownStyle(theme, letters),
      linkVariants: {
        ...(labelled?.addresses && { [`^(?:${labelled.addresses})$`]: { color: theme.ink, ...pill } }),
        ...(labelled?.faded && fade && { [`^(?:${labelled.faded})$`]: { color: fade, ...pill } }),
        // Quiet, in the words' own colour: a reply full of dates doesn't read as a page of links.
        ...(found && { [`^(?:${found.words})$`]: { color: theme.ink, underline: true } })
      }
    }),
    [theme, letters, found, labelled, fade]
  )
  const press = useCallback(
    ({ url }: { url: string }) => {
      const item = found?.byWords.get(url)
      if (item) return showDetected(item, source)
      if (safeLink(url)) openLink(url)
      else if (url.startsWith('/') && source) openFile(source, decodedPath(url))
    },
    [found, source]
  )
  const pressLong = useCallback(({ url }: { url: string }) => (safeLink(url) && !found?.byWords.has(url) ? holdLink(url) : hold?.()), [found, hold])
  const marked = useMemo(() => (mark ? markFound(text, mark.phrase) : text), [text, mark])
  const highlight = mark ? { color: theme.ink, ...foundLook(mark, theme) } : fade ? { color: fade, backgroundColor: 'transparent' } : null
  const resolve = useCallback(async ({ url }: { url: string }) => (url.startsWith('/') && source ? pictureOf(source, decodedPath(url)) : { uri: '' }), [source])
  return (
    <EnrichedMarkdownText
      markdown={shade?.text ?? marked}
      markdownStyle={highlight ? { ...style, highlight } : style}
      md4cFlags={highlight ? marks : undefined}
      flavor="github"
      selectable={selects}
      enableLinkPreview={selects}
      enableTaskListItemToggle={false}
      enableBlockContextMenu={selects}
      onLinkPress={press}
      onLinkLongPress={selects ? undefined : pressLong}
      linkPillContent={labelled?.content}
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

export const copyWords = (words: string) => void Clipboard.setStringAsync(words).then(() => announce('Copied'))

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
    add('Copy', 'doc.on.doc', () => copyWords(text))
  } else if (kind.type === 'address') {
    add('Open in Maps', 'map', () => void Linking.openURL(mapsURL(text)))
    add('Copy Address', 'doc.on.doc', () => copyWords(text))
  } else if (kind.type === 'phone') {
    add('Call', 'phone', () => void Linking.openURL(`tel:${dialled(kind.number)}`))
    add('Copy Phone Number', 'doc.on.doc', () => copyWords(text))
  } else {
    const path = copiedPath(kind.path)
    // A folder on the gateway has nothing to show here.
    if (source && !source.isDemo && !path.endsWith('/') && /\.[A-Za-z0-9]{1,8}$/.test(fileName(path))) add('Open', 'doc', () => openFile(source, path))
    add('Copy Path', 'doc.on.doc', () => copyWords(path))
  }
  showSheet(entries, text)
}
