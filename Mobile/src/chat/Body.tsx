/** A reply in its parts, where the reply put them: words, files, and pages that run. */
import { memo, useMemo } from 'react'
import { StyleSheet, View } from 'react-native'
import { fileKind } from '@/features/files/fileKind'
import { messageBlocks, namedFiles } from '@/features/thread/markdownBlocks'
import { type DetectedItem, detected } from '@/model/chat/detectedText'
import type { WidgetDirective } from '@/model/chat/widgetDirective'
import { FileView } from '../files/FileView'
import { PicturePile } from '../files/PicturePile'
import { Widget } from './Widget'
import { Words } from './Words'

type Part = { kind: 'words'; text: string } | { kind: 'file'; path: string; voice: boolean } | { kind: 'pictures'; paths: string[] } | { kind: 'widget'; directive: WidgetDirective }

/** A reply's parts: each file once, and pictures that come together as one pile. */
export function partsOf(text: string): Part[] {
  const blocks = messageBlocks(text)
  const shown = new Set(blocks.flatMap((block) => (block.kind === 'media' ? [block.path] : [])))
  const parts: Part[] = []
  const add = (path: string, voice: boolean) => {
    const last = parts.at(-1)
    if (fileKind(path) !== 'image') parts.push({ kind: 'file', path, voice })
    else if (last?.kind === 'pictures') last.paths.push(path)
    else parts.push({ kind: 'pictures', paths: [path] })
  }
  for (const block of blocks) {
    if (block.kind === 'widget') parts.push(block)
    else if (block.kind === 'media') add(block.path, block.voice)
    else {
      parts.push({ kind: 'words', text: block.text })
      for (const path of namedFiles(block.text)) {
        if (shown.has(path)) continue
        shown.add(path)
        add(path, false)
      }
    }
  }
  return parts
}

const none: readonly DetectedItem[] = []

/** `item` and `author`: the message, and the room member who wrote it. While it's being written, its dates and the like aren't looked for: they change with each word. */
export const Body = memo(function Body({ text, item = null, author = null, said = null, spoken, isWriting = false }: { text: string; item?: number | null; author?: string | null; said?: number | null; spoken?: Record<string, string>; isWriting?: boolean }) {
  const parts = useMemo(() => partsOf(text), [text])
  const items = isWriting ? none : detected(text, said)
  return (
    <View style={styles.parts}>
      {parts.map((part, index) =>
        part.kind === 'words' ? (
          <Words key={index} text={part.text} items={items} isWriting={isWriting} />
        ) : part.kind === 'widget' ? (
          <Widget key={index} directive={part.directive} item={item} author={author} />
        ) : part.kind === 'file' ? (
          <FileView key={index} path={part.path} voice={part.voice} transcript={spoken?.[part.path]} />
        ) : part.paths.length === 1 ? (
          <FileView key={index} path={part.paths[0]!} />
        ) : (
          <PicturePile key={index} paths={part.paths} />
        )
      )}
    </View>
  )
})

const styles = StyleSheet.create({ parts: { gap: 8 } })
