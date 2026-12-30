/** A long reply's shades, as the conversation draws them (`shadeMarks.ts`), and what they're asked with. */
import { useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { messageBlocks } from '@/features/thread/markdownBlocks'
import { AskedContext, type Shading } from '@/features/thread/shadeMarks'
import { splitAttachments } from '@/model/chat/attachment'
import { longReply, readLevels, replyShades } from '@/model/chat/shades/ReplyShades'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import { type ShadeFade, useLabs } from '@/model/settings/labs'

/** The person's last words before a message, for `AskedContext`. The same function while the conversation lasts, so its rows aren't drawn again. */
export function useAsked(items: readonly TranscriptItem[]): (item: number) => string {
  const latest = useRef(items)
  useEffect(() => {
    latest.current = items
  }, [items])
  return useCallback((id) => {
    const at = latest.current.findIndex((item) => item.id === id)
    const asked = latest.current.slice(0, Math.max(at, 0)).findLast((item) => item.content.kind === 'user')
    return asked?.content.kind === 'user' ? splitAttachments(asked.content.text).text : ''
  }, [])
}

export interface ReplyShading {
  /** One for each piece of Markdown in the reply, in order. */
  pieces: Shading[]
  /** The shades came while the reply was already on screen, so they fade in. */
  arrives: boolean
  fade: ShadeFade
}

/** The shades of the reply `item` says, once there are any. `null` for `item` while it's still being written. */
export function useReplyShading(text: string, item: number | null): ReplyShading | null {
  const asked = useContext(AskedContext)
  const { shades, shadeCount: count, shadeFade: fade } = useLabs()
  const on = shades !== null && asked !== null && item !== null
  const reply = useMemo(() => (on ? longReply(text, messageBlocks(text).flatMap((block) => (block.kind === 'markdown' ? [block.text] : []))) : null), [on, text])
  const levels = useSyncExternalStore(replyShades.subscribe, () => (reply ? replyShades.levelsOf(reply) : null))
  const [opened] = useState(levels)
  useEffect(() => {
    if (!reply || levels !== null || !asked || item === null) return
    return replyShades.want(reply, () => asked(item))
  }, [reply, levels, asked, item])
  // Not for another fade: that's a class, and the reply isn't read again for it.
  const pieces = useMemo(() => {
    if (!reply || levels === null) return null
    const all = readLevels(levels, count)
    const sentences = reply.outline.sentences.map((sentence) => sentence.text)
    let from = 0
    return reply.outline.counts.map((length) => {
      const piece = { sentences: sentences.slice(from, from + length), levels: all.slice(from, from + length) }
      from += length
      return piece
    })
  }, [reply, levels, count])
  return pieces && { pieces, arrives: opened === null, fade }
}
