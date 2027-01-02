/**
 * Messages: yours at the right, a Bot's at the left, each with what a swipe, a hold and a search do
 * to it. What changes often (being found, being faded while you edit) is read by a small piece of
 * its own, so the message around it isn't drawn again.
 */
import { Fragment, type ReactNode, useCallback, useContext, useMemo, useSyncExternalStore } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import type { MenuEntry } from '@/components/menu'
import { composerState } from '@/features/composer/composerState'
import { messageParts, quoted } from '@/features/composer/quotes'
import { fileKind } from '@/features/files/fileKind'
import { timeOf } from '@/features/thread/dateLabels'
import { linkParts } from '@/features/thread/textLinks'
import { type AttachmentRef, refName, splitAttachments } from '@/model/chat/attachment'
import { type DetectedItem, detected, detectedParts } from '@/model/chat/detectedText'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import { isVoiceNote, splitVoiceNote } from '@/model/chat/voiceNote'
import { phraseRanges } from '@/model/search/findPhrase'
import { ReadAloud } from '@/model/voice/readAloud'
import { PlainButton } from '../Controls'
import { FileTile, FileView } from '../files/FileView'
import { PicturePile } from '../files/PicturePile'
import { Files, type FileSource } from '../files/source'
import { useTheme } from '../theme'
import { FoundIn, foundLook, markedText, useFound } from './found'
import { Hold, useHold } from './hold'
import { linkLook, useLinkStates } from './linkLook'
import { LinkWords } from './LinkWords'
import { type Held, holdMessage } from './MessageSheet'
import { usePlace } from './place'
import { Reactions, StopReading } from './Reactions'
import { useLetters } from './size'
import { Swipes } from './Swipes'
import { showDetected } from './Words'

/**
 * A message and what you can do to it. `text` is what Copy takes; `reads` for a Bot's words, which
 * can be read aloud. `author` is who VoiceOver says wrote it.
 */
export function Said({ item, text, author, isMine = false, isMarkdown = !isMine, reads = false, children }: { item: TranscriptItem; text: string; author: string; isMine?: boolean; isMarkdown?: boolean; reads?: boolean; children: ReactNode }) {
  const { gateway, contact, actions } = usePlace()
  const canReply = quoted(item, author) !== null
  const held = useMemo<Held>(() => ({ item, text, isMarkdown, readingKey: reads ? ReadAloud.key(gateway.id, contact.id, item.id) : null }), [item, text, isMarkdown, reads, gateway.id, contact.id])
  const hold = useCallback((more?: MenuEntry[]) => holdMessage(actions, held, more), [actions, held])
  const time = item.date === null ? null : timeOf(item.date)
  return (
    <FoundIn.Provider value={item.id}>
      <Hold.Provider value={hold}>
        <Swipes onReply={canReply ? () => actions.reply(item) : null} time={time}>
          <Fading item={item.id}>
            <Marked item={item.id} />
            <Pressable
              accessible
              accessibilityRole="header"
              accessibilityLabel={[author, time].filter(Boolean).join(', ')}
              accessibilityActions={[...(canReply ? [{ name: 'reply', label: 'Reply' }] : []), { name: 'more', label: 'More' }]}
              onAccessibilityAction={({ nativeEvent }) => (nativeEvent.actionName === 'reply' ? actions.reply(item) : hold())}
              style={styles.name}
            />
            <Pressable accessible={false} delayLongPress={350} onLongPress={() => hold()}>
              {children}
            </Pressable>
            {held.readingKey !== null && <StopReading readingKey={held.readingKey} />}
            <Reactions item={item} isMine={isMine} />
          </Fading>
        </Swipes>
      </Hold.Provider>
    </FoundIn.Provider>
  )
}

/** What follows the message you're rewriting is faded: sending replaces it. */
function Fading({ item, children }: { item: number; children: ReactNode }) {
  const { gateway, contact } = usePlace()
  const composer = composerState(gateway.id, contact.id)
  const isFaded = useSyncExternalStore(composer.subscribe, () => composer.editing !== null && item > composer.editing)
  return <View style={isFaded && styles.faded}>{children}</View>
}

/** Behind the message a jump went to, for a moment, and a bar beside the ones Find matched. */
function Marked({ item }: { item: number }) {
  const theme = useTheme()
  const { marks, finder } = usePlace()
  const isFound = useSyncExternalStore(marks.subscribe, () => marks.found === item)
  const mark = useSyncExternalStore(finder.subscribe, () => finder.mark(item))
  if (!isFound && !mark) return null
  return (
    <>
      {isFound && <View pointerEvents="none" style={[styles.found, { backgroundColor: theme.foundFill, borderColor: theme.foundBorder }]} />}
      {mark && <View pointerEvents="none" style={[styles.bar, { backgroundColor: theme.foundBorder, opacity: mark === 'current' ? 1 : 0.4 }]} />}
    </>
  )
}

/** The words of a message of yours, without what it quotes or carries. */
export function wordsOf(text: string): string {
  return messageParts(splitAttachments(text).text).flatMap((part) => (part.kind === 'text' ? [part.text] : [])).join('\n\n')
}

const none: readonly DetectedItem[] = []

/** Your message: its files, then what it quotes, each quote with what you said to it. `item`: none while it's on its way. */
export function Yours({ text: raw, item = null, joinsAbove = false, joinsBelow = false, files }: { text: string; item?: TranscriptItem | null; joinsAbove?: boolean; joinsBelow?: boolean; /** More of its files: a room's come beside its words. */ files?: ReactNode }) {
  const theme = useTheme()
  const { text: withNote, attachments } = splitAttachments(raw)
  // What a voice note says rides at the end of the words; it shows under the note instead.
  const { text, transcript } = attachments.some(({ path }) => isVoiceNote(path)) ? splitVoiceNote(withNote) : { text: withNote, transcript: null }
  const parts = messageParts(text.trim())
  const pictures = attachments.filter((file) => file.kind === 'image' || fileKind(file.path) === 'image')
  return (
    <View style={styles.yours}>
      {pictures.length > 1 ? <PicturePile paths={pictures.map(({ path }) => path)} isYours /> : pictures.map(({ path }) => <FileView key={path} path={path} />)}
      {attachments.map((file) => !pictures.includes(file) && <Attached key={file.path} file={file} transcript={transcript} />)}
      {files}
      {parts.length > 0 && (
        <View style={[styles.words, { backgroundColor: theme.userBubble }, joinsAbove && styles.joinsAbove, joinsBelow && styles.joinsBelow]}>{parts.map((part, index) => (part.kind === 'quote' ? <Quote key={index} text={part.text} item={item} follows={index > 0 && parts[index - 1]!.kind !== 'quote'} /> : <Plain key={index} text={part.text} items={item ? detected(part.text, item.date) : none} />))}</View>
      )}
    </View>
  )
}

function Attached({ file, transcript }: { file: AttachmentRef; transcript: string | null }) {
  const kind = fileKind(file.path)
  if (kind === 'audio' || kind === 'video') return <FileView path={file.path} voice={isVoiceNote(file.path)} transcript={isVoiceNote(file.path) ? (transcript ?? undefined) : undefined} />
  return <FileTile path={file.path} name={refName(file) || undefined} />
}

/** What you answered. A tap goes to it, and there's a way back. */
function Quote({ text, item, follows }: { text: string; item: TranscriptItem | null; follows: boolean }) {
  const theme = useTheme()
  const hold = useHold()
  const { finder } = usePlace()
  return (
    <PlainButton {...hold} disabled={item === null} onPress={() => finder.followQuote(text, item!.id)} accessibilityRole="button" accessibilityHint="Shows the quoted message" style={[styles.quote, { borderColor: `${theme.userInk}59` }, follows && styles.after]}>
      <Text style={{ fontSize: 13, lineHeight: 18, color: `${theme.userInk}b3` }} numberOfLines={2}>
        {text}
      </Text>
    </PlainButton>
  )
}

/** Your own words: plain, with what a tap opens in them underlined. */
function Plain({ text, items }: { text: string; items: readonly DetectedItem[] }) {
  const theme = useTheme()
  const hold = useHold()
  const source: FileSource | null = useContext(Files)
  const letters = useLetters()
  const states = useLinkStates(text)
  const line = { textDecorationLine: 'underline' } as const
  const found = useFound()
  const ranges = found ? phraseRanges(found.phrase, text) : []
  const mark = found && foundLook(found, theme)
  let at = 0
  /** The next words, marked where Find's phrase is in them. */
  const next = (words: string) => {
    at += words.length
    return markedText(words, at - words.length, ranges, mark)
  }
  return (
    <Text style={{ fontSize: letters.size, lineHeight: letters.line, color: theme.userInk }} onLongPress={hold.onLongPress}>
      {linkParts(text).map((part, index) => {
        if (part.kind === 'link') {
          // A shortened one is marked whole: what was found may not show in it.
          const isMarked = next(part.text) !== part.text
          return <LinkWords key={index} href={part.href} words={part.text} look={linkLook(part.href, part.text, states, theme)} size={letters.size} tint={isMarked && found!.isCurrent ? theme.findInk : theme.userInk} style={isMarked ? mark! : undefined} />
        }
        return detectedParts(part.text, items).map((piece, place) => {
          const words = next(piece.text)
          return piece.item === null ? (
            <Fragment key={`${index}:${place}`}>{words}</Fragment>
          ) : (
            <Text key={`${index}:${place}`} onPress={() => showDetected(items[piece.item!]!, source)} onLongPress={hold.onLongPress} accessibilityRole="button" style={line}>
              {words}
            </Text>
          )
        })
      })}
    </Text>
  )
}

/** The Bot's own words that no message of yours asked for, with where they come from over them. */
export function Titled({ title, children }: { title: ReactNode; children: ReactNode }) {
  return (
    <View style={styles.titled}>
      {title}
      {children}
    </View>
  )
}

const styles = StyleSheet.create({
  name: { position: 'absolute', top: 0, left: 0, right: 0, height: 1 },
  faded: { opacity: 0.4 },
  found: { position: 'absolute', top: -4, bottom: -4, left: -6, right: -6, borderRadius: 22, borderWidth: 2 },
  bar: { position: 'absolute', top: 4, bottom: 4, left: -9, width: 4, borderRadius: 2 },
  yours: { alignItems: 'flex-end', gap: 6, paddingLeft: 56 },
  words: { borderRadius: 18, paddingHorizontal: 14, paddingVertical: 9, gap: 6 },
  joinsAbove: { borderTopRightRadius: 6 },
  joinsBelow: { borderBottomRightRadius: 6 },
  quote: { borderLeftWidth: 2, paddingLeft: 8 },
  after: { marginTop: 4 },
  titled: { gap: 6 }
})
