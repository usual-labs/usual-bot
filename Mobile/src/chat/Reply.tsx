/**
 * A Bot's message in its parts, where it put them. Its words are in bubbles; each table is on a card
 * of its own between them, and pictures that came by themselves need no bubble.
 */
import { memo, useContext, useMemo } from 'react'
import { StyleSheet, useWindowDimensions, View } from 'react-native'
import { fileKind } from '@/features/files/fileKind'
import { messageBlocks, namedFiles } from '@/features/thread/markdownBlocks'
import type { TableModel } from '@/features/thread/tableTools'
import { type DetectedItem, detected } from '@/model/chat/detectedText'
import { gatherPictures } from '@/model/chat/picturePile'
import type { WidgetDirective } from '@/model/chat/widgetDirective'
import { FileView } from '../files/FileView'
import { PicturePile } from '../files/PicturePile'
import { Bubble, IsMember, sideRoom } from './Bubble'
import { Table } from './Table'
import { Widget } from './Widget'
import { Text, wordsAndTables } from './Words'

type Part = { kind: 'words'; text: string } | { kind: 'table'; table: TableModel } | { kind: 'file'; path: string; voice: boolean } | { kind: 'pictures'; paths: string[] } | { kind: 'widget'; directive: WidgetDirective }
type Segment = { kind: 'table'; table: TableModel } | { kind: 'bubble' | 'bare'; parts: Part[] }

const isPicture = (part: Part): part is Extract<Part, { kind: 'file' }> => part.kind === 'file' && fileKind(part.path) === 'image'

/** A reply's parts: each file once, and pictures that come together as one pile. */
export function partsOf(text: string): Part[] {
  const blocks = messageBlocks(text)
  const shown = new Set(blocks.flatMap((block) => (block.kind === 'media' ? [block.path] : [])))
  const parts = blocks.flatMap((block): Part[] => {
    if (block.kind === 'widget') return [block]
    if (block.kind === 'media') return [{ kind: 'file', path: block.path, voice: block.voice }]
    const named = namedFiles(block.text).filter((path) => !shown.has(path))
    for (const path of named) shown.add(path)
    return [...wordsAndTables(block.text), ...named.map((path) => ({ kind: 'file', path, voice: false }) as const)]
  })
  return gatherPictures(parts, isPicture).map((run) => (run.kind === 'one' ? run.part : { kind: 'pictures', paths: run.parts.filter(isPicture).map(({ path }) => path) }))
}

export function segmentsOf(parts: readonly Part[]): Segment[] {
  const segments: Segment[] = []
  for (const part of parts) {
    const last = segments.at(-1)
    if (part.kind === 'table') segments.push(part)
    else if (last && last.kind !== 'table') last.parts.push(part)
    else segments.push({ kind: 'bubble', parts: [part] })
  }
  return segments.map((segment) => (segment.kind === 'bubble' && segment.parts.length === 1 && segment.parts[0]!.kind === 'pictures' ? { ...segment, kind: 'bare' } : segment))
}

const none: readonly DetectedItem[] = []
/** The list's own sides, and a room member's picture beside its message. */
const listSides = 2 * 16
const besidePicture = 38
const widest = 560

/** `item` and `author`: the message, and the room member who wrote it. While it's being written, its dates and the like aren't looked for: they change with each word. */
export const Reply = memo(function Reply({ text, item = null, author = null, said = null, spoken, isWriting = false, joinsAbove = false, joinsBelow = false }: { text: string; item?: number | null; author?: string | null; said?: number | null; spoken?: Record<string, string>; isWriting?: boolean; joinsAbove?: boolean; joinsBelow?: boolean }) {
  const window = useWindowDimensions()
  const isMember = useContext(IsMember)
  const segments = useMemo(() => segmentsOf(partsOf(text)), [text])
  const items = isWriting ? none : detected(text, said)
  const room = Math.min(widest, window.width - listSides - sideRoom - (isMember ? besidePicture : 0))
  const drawn = (parts: readonly Part[]) =>
    parts.map((part, index) =>
      part.kind === 'words' ? (
        <Text key={index} text={part.text} items={items} isWriting={isWriting} />
      ) : part.kind === 'widget' ? (
        <Widget key={index} directive={part.directive} item={item} author={author} />
      ) : part.kind === 'file' ? (
        <FileView key={index} path={part.path} voice={part.voice} transcript={spoken?.[part.path]} />
      ) : part.kind === 'pictures' ? (
        <PicturePile key={index} paths={part.paths} />
      ) : null
    )
  if (segments.length === 1 && segments[0]!.kind === 'bare') return drawn(segments[0]!.parts)
  return (
    // Its parts are as wide as the widest of them.
    <View style={styles.reply}>
      {segments.map((segment, index) =>
        segment.kind === 'table' ? (
          <Table key={index} table={segment.table} items={items} room={room} />
        ) : segment.kind === 'bare' ? (
          <View key={index}>{drawn(segment.parts)}</View>
        ) : (
          <Bubble key={index} joinsAbove={joinsAbove && index === 0} joinsBelow={joinsBelow && index === segments.length - 1}>
            <View style={styles.parts}>{drawn(segment.parts)}</View>
          </Bubble>
        )
      )}
    </View>
  )
})

const styles = StyleSheet.create({
  reply: { alignSelf: 'flex-start', maxWidth: '100%', gap: 16 },
  parts: { gap: 8 }
})
