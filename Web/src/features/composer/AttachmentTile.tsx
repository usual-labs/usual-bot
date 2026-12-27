/**
 * Port of `chipTile` in UsualUI/Thread/Attachments.swift, `VideoChip` in VideoAttachments.swift and
 * AttachmentNote.swift: one file waiting in the message box, and the line under them all that says
 * what isn't attached.
 */
import { File as FileIcon, FileText, Image as ImageIcon, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { tooLargeNote } from '@/features/composer/attachments'
import { fileKind } from '@/features/files/fileKind'
import { fileSizeWords } from '@/lib/fileSize'
import { playTime, spokenPlayTime } from '@/lib/playTime'
import { cn } from '@/lib/utils'
import { type Attachment, attachmentKind } from '@/model/chat/attachment'

/** Why what was dropped or pasted last isn't attached, until its ✕ or the next drop. */
export function AttachmentProblemLine({ text, onDismiss }: { text: string; onDismiss: () => void }) {
  return (
    <div className="flex min-h-[18px] items-center gap-1.5 px-2 text-[12px] text-ink">
      <p className="line-clamp-2 min-w-0 flex-1" aria-label={text}>
        {text}
      </p>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label="Dismiss"
            onClick={onDismiss}
            className="grid size-[18px] shrink-0 cursor-pointer place-items-center rounded-full text-secondary-ink outline-none hover:bg-ink/8 hover:text-ink focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <X className="size-3" strokeWidth={2.5} aria-hidden="true" />
          </button>
        </TooltipTrigger>
        <TooltipContent side="top">Dismiss</TooltipContent>
      </Tooltip>
    </div>
  )
}

/** One waiting file: an image as a thumbnail, a video as a still, anything else by name. A file the gateway would refuse says so. */
export function AttachmentTile({ attachment, onOpen }: { attachment: Attachment; onOpen: () => void }) {
  const isImage = attachmentKind(attachment) === 'image'
  const [url, setUrl] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!isImage) return
    const made = URL.createObjectURL(attachment.data)
    setUrl(made)
    return () => URL.revokeObjectURL(made)
  }, [attachment.data, isImage])
  const tooLarge = tooLargeNote(attachment)
  if (isImage && url && !failed && !tooLarge) {
    return (
      <button type="button" title={`Open ${attachment.name}`} onClick={onOpen} className="block size-16 cursor-zoom-in overflow-hidden rounded-[12px] bg-ink/8 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
        <img src={url} alt={`Image ${attachment.name}`} className="size-full object-cover" onError={() => setFailed(true)} />
      </button>
    )
  }
  const kind = fileKind(attachment.name, attachment.data.type)
  if (kind === 'video' && !failed && !tooLarge) return <VideoTile attachment={attachment} onFail={() => setFailed(true)} />
  const Icon = isImage ? ImageIcon : kind === 'pdf' || kind === 'markdown' || kind === 'text' ? FileText : FileIcon
  return (
    <span
      className={cn('flex min-h-10 items-center gap-2 rounded-[12px] bg-ink/8 px-3', tooLarge && 'py-1.5')}
      aria-label={`${isImage ? 'Image' : 'File'} ${attachment.name}${tooLarge ? `. ${tooLarge}` : ''}`}
      role="img"
    >
      <Icon className="size-4 shrink-0 text-secondary-ink" aria-hidden="true" />
      <span className="flex min-w-0 flex-col">
        <span className="max-w-[180px] truncate text-[13px] text-ink">{attachment.name}</span>
        {tooLarge && <span className="text-[11.5px] text-danger">{tooLarge}</span>}
      </span>
    </span>
  )
}

/** A video as a still with its length in the corner. One this browser can't play goes by its name (`onFail`). */
function VideoTile({ attachment, onFail }: { attachment: Attachment; onFail: () => void }) {
  const [url, setUrl] = useState<string | null>(null)
  const [seconds, setSeconds] = useState<number | null>(null)
  useEffect(() => {
    const made = URL.createObjectURL(attachment.data)
    setUrl(made)
    return () => URL.revokeObjectURL(made)
  }, [attachment.data])
  const spoken = [attachment.name, seconds === null ? null : spokenPlayTime(seconds), fileSizeWords(attachment.data.size)].filter(Boolean).join(', ')
  return (
    <span role="img" aria-label={spoken} className="relative block h-16 w-[104px] overflow-hidden rounded-[12px] bg-ink/8">
      {url && (
        <video
          // The first frame can be black before it plays: a moment in.
          src={`${url}#t=0.1`}
          muted
          playsInline
          preload="metadata"
          aria-hidden="true"
          tabIndex={-1}
          className="pointer-events-none size-full object-cover"
          onLoadedMetadata={(event) => {
            const { duration, videoWidth } = event.currentTarget
            // Sound alone, in a video's file: nothing to show.
            if (videoWidth === 0) onFail()
            else if (Number.isFinite(duration)) setSeconds(duration)
          }}
          onError={onFail}
        />
      )}
      {seconds !== null && <span className="absolute bottom-1 left-1 rounded-full bg-black/60 px-[7px] py-[3px] text-[11.5px] leading-none font-semibold text-white tabular-nums">{playTime(seconds)}</span>}
    </span>
  )
}
