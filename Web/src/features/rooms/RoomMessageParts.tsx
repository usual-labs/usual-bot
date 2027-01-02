/**
 * What a member's reply answers, as a quote over it, and the files that came with a room message, as tiles.
 * Images show a small copy and open in the picture viewer; any other file opens in the side pane, which
 * reads it from the gateway (`groups.attachment.download`).
 */
import { FileText, ImageIcon, Reply } from 'lucide-react'
import { fileSizeWords } from '@/lib/fileSize'
import { memberColorClass, memberColorStyle, type MemberColor } from '@/features/rooms/memberColor'
import { cn } from '@/lib/utils'
import { useChatPicture } from '@/features/thread/chatPicture'
import { AudioMessage } from '@/features/thread/Media'
import { useMediaSource } from '@/features/thread/mediaSource'
import { isVoiceNote } from '@/model/chat/voiceNote'
import type { ShownFile } from '@/model/pane/tabs'
import { opensFiles, roomFileAddress } from '@/model/rooms/roomFiles'
import type { RoomFile } from '@/model/rooms/roomMessages'
import type { RoomThread } from '@/model/rooms/RoomThread'

/** Beside a member's avatar, where its name and bubble start. */
export const memberInset = 38

/**
 * What a member's reply answers, over the reply: a line of the original in its writer's colour.
 * Clicking it shows the original. Only there when something came between the two (`RoomReplies`).
 */
export function RoomReplyQuote({ author, text, color, onShow }: { author: string; text: string; color: MemberColor | null; onShow: () => void }) {
  const style = color ? memberColorStyle(color) : undefined
  return (
    <button
      type="button"
      onClick={onShow}
      title="Show the message this answers"
      aria-label={`Answering ${author}: ${text}`}
      aria-description="Shows that message"
      style={{ ...style, marginLeft: memberInset, maxWidth: `min(calc(100% - ${memberInset}px), 560px)` }}
      className="mb-1 flex items-center gap-1.5 rounded-[6px] text-left text-[13px] outline-none hover-fill focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      <span aria-hidden="true" className={cn('h-4 w-0.5 shrink-0 rounded-full opacity-70', color ? 'bg-[var(--member-light)] dark:bg-[var(--member-dark)]' : 'bg-ink')} />
      <Reply aria-hidden="true" className="size-3 shrink-0 text-secondary-ink" />
      <span className="min-w-0 truncate">
        <span className={cn('font-medium', color ? memberColorClass : 'text-ink')}>{author}</span>
        <span className="text-secondary-ink">{'  '}{text}</span>
      </span>
    </button>
  )
}

/** The files that came with a room message. Yours sit against the trailing edge, as your bubble does. */
export function RoomFilesRow({ files, transcript = null, room, isMine, openFile }: { files: RoomFile[]; /** What a voice note among them says. */ transcript?: string | null; room: RoomThread; isMine: boolean; openFile: (file: ShownFile) => void }) {
  return (
    <div className={cn('mt-1 flex flex-wrap gap-1.5', isMine ? 'justify-end pl-16' : 'pr-16')} style={isMine ? undefined : { paddingLeft: memberInset }}>
      {files.map((file) =>
        isVoiceNote(file.name) && opensFiles(room) ? (
          <AudioMessage key={file.attachmentId} path={roomFileAddress(file)} isVoice transcript={transcript ?? undefined} />
        ) : (
          <RoomFileTile key={file.attachmentId} file={file} room={room} openFile={openFile} />
        )
      )}
    </div>
  )
}

/** One file from a room message: an image as a small picture once read, anything else by name. */
function RoomFileTile({ file, room, openFile }: { file: RoomFile; room: RoomThread; openFile: (file: ShownFile) => void }) {
  const opens = opensFiles(room)
  const source = useMediaSource()
  // A failure leaves the name.
  const { phase } = useChatPicture(file.kind === 'image' && opens ? roomFileAddress(file) : null)
  const thumbnail = phase.kind === 'ready' ? phase.url : null

  const open = () => {
    // Among the room's other pictures, and the viewer reads it itself.
    if (file.kind === 'image' && source?.openPicture) return source.openPicture(roomFileAddress(file), null)
    openFile({ kind: 'roomFile', id: file.attachmentId, name: file.name })
  }

  const Icon = file.kind === 'image' ? ImageIcon : FileText
  return (
    <button
      type="button"
      onClick={open}
      disabled={!opens}
      title={opens ? undefined : 'This gateway can’t send files back'}
      aria-label={`${file.kind === 'image' ? 'Image' : 'File'} ${file.name}`}
      className="rounded-[12px] outline-none enabled:hover:brightness-90 focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      {file.kind === 'image' && thumbnail ? (
        <img src={thumbnail} alt="" className="block size-16 rounded-[12px] object-cover" />
      ) : (
        <span className="flex min-h-10 items-center gap-2 rounded-[12px] bg-selection px-3 py-1.5 text-left">
          <Icon aria-hidden="true" className="size-4 shrink-0 text-secondary-ink" />
          <span className="flex min-w-0 flex-col">
            <span className="max-w-[220px] truncate text-[13px] text-ink">{file.name}</span>
            <span className="text-[12px] text-secondary-ink">{fileSizeWords(file.size)}</span>
          </span>
        </span>
      )}
    </button>
  )
}
