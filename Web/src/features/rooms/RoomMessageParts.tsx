/**
 * Port of UsualUI/Room/RoomMessageParts.swift: what a member's reply answers, as a quote over it,
 * and the files that came with a room message, as tiles. Images show a small copy and open in the
 * picture viewer among the room's others; any other file opens in the file viewer once it's read
 * from the gateway (`groups.attachment.download`).
 */
import { FileText, ImageIcon, LoaderCircle, Reply } from 'lucide-react'
import { useEffect, useState } from 'react'
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog'
import type { ViewedFile } from '@/features/files/fileSource'
import { memberColorClass, memberColorStyle, type MemberColor } from '@/features/rooms/memberColor'
import { describeError } from '@/gateway/errors'
import { Tip } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { useMediaSource } from '@/features/thread/mediaSource'
import { opensFiles, roomFileData, roomFilePath } from '@/model/rooms/roomFiles'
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
    <Tip text="Show the message this answers">
      <button
        type="button"
        onClick={onShow}
        aria-label={`Answering ${author}: ${text}`}
        aria-description="Shows that message"
        style={{ ...style, marginLeft: memberInset, maxWidth: `min(calc(100% - ${memberInset}px), 560px)` }}
        className="mb-1 flex cursor-pointer items-center gap-1.5 rounded-[6px] text-left text-[12.5px] outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        <span aria-hidden="true" className={cn('h-4 w-0.5 shrink-0 rounded-full opacity-70', color ? 'bg-[var(--member-light)] dark:bg-[var(--member-dark)]' : 'bg-ink')} />
        <Reply aria-hidden="true" className="size-3 shrink-0 text-secondary-ink" />
        <span className="min-w-0 truncate">
          <span className={cn('font-semibold', color ? memberColorClass : 'text-ink')}>{author}</span>
          <span className="text-secondary-ink">{'  '}{text}</span>
        </span>
      </button>
    </Tip>
  )
}

/** A file's size as a file browser says it. */
export function fileSizeWords(bytes: number): string {
  if (bytes < 1000) return bytes === 1 ? '1 byte' : `${bytes} bytes`
  const [size, unit] = bytes < 1e6 ? [bytes / 1e3, 'KB'] : bytes < 1e9 ? [bytes / 1e6, 'MB'] : [bytes / 1e9, 'GB']
  const shown = size < 10 && unit !== 'KB' ? size.toFixed(1).replace(/\.0$/, '') : String(Math.round(size))
  return `${shown} ${unit}`
}

/** Addresses of files already read, for the page's life; large ones aren't kept. */
const addresses = new Map<string, string>()

async function addressOf(room: RoomThread, file: RoomFile): Promise<{ url: string; kept: boolean }> {
  const known = addresses.get(file.attachmentId)
  if (known) return { url: known, kept: true }
  const data = await roomFileData(room, file)
  const url = URL.createObjectURL(data)
  const kept = data.size <= 4_000_000
  if (kept) addresses.set(file.attachmentId, url)
  return { url, kept }
}

/** The files that came with a room message. Yours sit against the trailing edge, as your bubble does. */
export function RoomFilesRow({ files, room, isMine, openFile }: { files: RoomFile[]; room: RoomThread; isMine: boolean; openFile: (file: ViewedFile) => void }) {
  return (
    <div className={cn('mt-1 flex flex-wrap gap-1.5', isMine ? 'justify-end pl-16' : 'pr-16')} style={isMine ? undefined : { paddingLeft: memberInset }}>
      {files.map((file) => (
        <RoomFileTile key={file.attachmentId} file={file} room={room} openFile={openFile} />
      ))}
    </div>
  )
}

/** One file from a room message: an image as a small picture once read, anything else by name. */
function RoomFileTile({ file, room, openFile }: { file: RoomFile; room: RoomThread; openFile: (file: ViewedFile) => void }) {
  const opens = opensFiles(room)
  const source = useMediaSource()
  const [thumbnail, setThumbnail] = useState<string | null>(() => addresses.get(file.attachmentId) ?? null)
  const [loading, setLoading] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  useEffect(() => {
    if (file.kind !== 'image' || !opens || thumbnail !== null) return
    let current = true
    let made: string | null = null
    addressOf(room, file).then(
      ({ url, kept }) => {
        if (!kept) made = url
        if (current) setThumbnail(url)
        else if (made) URL.revokeObjectURL(made)
      },
      // A failure leaves the name.
      () => undefined
    )
    return () => {
      current = false
      if (made) URL.revokeObjectURL(made)
    }
  }, [file, room, opens, thumbnail])

  const open = () => {
    // A picture opens in the picture viewer, among the room's others, which reads it itself.
    if (file.kind === 'image' && source?.openPicture) return source.openPicture(roomFilePath(file.attachmentId), null)
    setLoading(true)
    roomFileData(room, file)
      .then((data) => openFile({ name: file.name, data, mime: file.mime, size: file.size }))
      .catch((error: unknown) => setProblem(`“${file.name}” couldn’t be read from the gateway. ${describeError(error)}`))
      .finally(() => setLoading(false))
  }

  const label = `${file.kind === 'image' ? 'Image' : 'File'} ${file.name}`
  return (
    <>
      <Tip text={opens ? `Open ${file.name}` : 'This gateway can’t send files back'}>
        <button
          type="button"
          // Not `disabled` while the gateway can't send it: a disabled button gets no tip saying why.
          onClick={() => opens && open()}
          disabled={loading}
          aria-disabled={!opens || undefined}
          aria-label={label}
          className="cursor-pointer rounded-[12px] outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-default aria-disabled:cursor-default"
        >
          {file.kind === 'image' && thumbnail ? (
            <img src={thumbnail} alt="" className="block size-16 rounded-[12px] object-cover" />
          ) : (
            <span className="flex min-h-10 items-center gap-2 rounded-[12px] bg-selection px-3 py-1.5 text-left">
              {loading ? (
                <LoaderCircle aria-hidden="true" className="size-4 shrink-0 animate-spin text-secondary-ink" />
              ) : file.kind === 'image' ? (
                <ImageIcon aria-hidden="true" className="size-4 shrink-0 text-secondary-ink" />
              ) : (
                <FileText aria-hidden="true" className="size-4 shrink-0 text-secondary-ink" />
              )}
              <span className="flex min-w-0 flex-col">
                <span className="max-w-[220px] truncate text-[13px] text-ink">{file.name}</span>
                <span className="text-[11px] text-secondary-ink">{fileSizeWords(file.size)}</span>
              </span>
            </span>
          )}
        </button>
      </Tip>
      {problem !== null && (
        <AlertDialog open onOpenChange={(isOpen) => !isOpen && setProblem(null)}>
          <AlertDialogContent className="bg-floating">
            <AlertDialogHeader>
              <AlertDialogTitle>The file didn’t open</AlertDialogTitle>
              <AlertDialogDescription>{problem}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel autoFocus>OK</AlertDialogCancel>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </>
  )
}

/** What a message you're sending carries, beside it until the room has it. */
export function sendingFilesWords(files: readonly string[]): string {
  return files.length === 1 ? `Sending ${files[0]}…` : `Sending ${files.length} files…`
}
