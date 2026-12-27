/**
 * Port of UsualUI/Thread/ChatRail.swift: a slim rail at the conversation's side, where there's room
 * beside the messages. A line marks where each day starts and a dot each message of yours; a click
 * goes there. Its top says when earlier messages aren't loaded. Only while Labs has it on: a long
 * chat's marks run together.
 */
import { MoreVertical } from 'lucide-react'
import { memo, useMemo } from 'react'
import { useChatPreferences } from '@/features/settings/chatPreferences'
import { useIsPhone } from '@/features/shell/navigation'
import { type ChatFinder, useChatFinder } from '@/features/thread/chatFinder'
import { isOutlineWorthShowing, type OutlineMark, outlineMarks } from '@/model/chat/chatOutline'
import type { TranscriptItem } from '@/model/chat/transcriptItem'

export function ChatRail({ items }: { items: readonly TranscriptItem[] }) {
  const finder = useChatFinder()
  const isPhone = useIsPhone()
  if (!useChatPreferences().showsOutline || isPhone || !finder) return null
  return <Rail finder={finder} items={items} />
}

function Rail({ finder, items }: { finder: ChatFinder; items: readonly TranscriptItem[] }) {
  // Made again when messages come or go, not with each word of a reply.
  const key = `${items.length}:${items[0]?.id}:${items[items.length - 1]?.id}`
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const marks = useMemo(() => outlineMarks(items), [key])
  if (!isOutlineWorthShowing(marks)) return null
  // Hidden where the chat has less than 70px either side of its column (`--column-max`).
  return (
    <div className="@container pointer-events-none absolute inset-0">
      <RailMarks marks={marks} partial={!finder.hasAll()} finder={finder} />
    </div>
  )
}

const earlierMissing = 'Earlier messages aren’t loaded here'

const RailMarks = memo(function RailMarks({ marks, partial, finder }: { marks: readonly OutlineMark[]; partial: boolean; finder: ChatFinder }) {
  return (
    <div role="group" aria-label="Days and your messages" className="pointer-events-auto absolute top-3.5 right-[26px] bottom-[18px] hidden w-4 flex-col items-center gap-1.5 @min-[908px]:flex">
      {partial && (
        <span role="img" aria-label={earlierMissing} title={earlierMissing} className="flex h-3.5 w-4 shrink-0 items-center justify-center text-secondary-ink">
          <MoreVertical className="size-3" aria-hidden="true" />
        </span>
      )}
      <div className="relative w-4 min-h-0 flex-1">
        <span aria-hidden="true" className="absolute inset-y-0 left-[7px] w-0.5 rounded-full bg-border" />
        {marks.map((mark) => (
          <button
            key={`${mark.kind}${mark.item}`}
            type="button"
            title={mark.kind === 'day' ? mark.title : `You: ${mark.title}`}
            aria-label={mark.kind === 'day' ? `Go to ${mark.title}` : `Your message: ${mark.title}`}
            onClick={() => finder.go(mark.item)}
            style={{ top: `calc((100% - 8px) * ${mark.place})` }}
            className="absolute left-0 flex h-2 w-4 items-center justify-center"
          >
            <span aria-hidden="true" className={mark.kind === 'day' ? 'h-0.5 w-3 rounded-full bg-secondary-ink' : 'size-1.5 rounded-full bg-ink/55'} />
          </button>
        ))}
      </div>
    </div>
  )
})
