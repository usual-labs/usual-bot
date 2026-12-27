/**
 * Port of `AttachButton` and `AttachmentChips` in UsualUI/Thread/Attachments.swift.
 *
 * The + at the start of the message box: on a wide page it opens the file picker, or in a chat
 * offers Choose Files, Record Voice Note and Dictate, as the Mac does, and Add What's on Screen
 * where the browser can share it (`screenSnapshot.ts`); on a phone it offers Photo Library,
 * Take Photo, Scan Document and Choose Files, and in a chat Record Voice Note, as the iPhone app
 * does. Scan Document is the browser's camera, one photo (`scannedName`). Files
 * waiting in the box show as tiles above the text, each with a button to remove it; an image as its
 * thumbnail, a long paste as its first line (`PastedTextChip`), and a voice note with what was
 * heard in it (`VoiceNoteChip`). A picture's pencil marks it up before it goes (`MarkupDialog`).
 */
import { AudioLines, Camera, Mic, MonitorUp, Pencil, ScanLine, File as FileIcon, FileText, FolderOpen, Image as ImageIcon, Images, Plus, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuShortcut, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { attachmentsFrom, scannedName, tooLargeNote } from '@/features/composer/attachments'
import { composerButtonLooks, roundButton } from '@/features/composer/ComposerButtons'
import { MarkupDialog } from '@/features/composer/MarkupDialog'
import { PastedTextChip } from '@/features/composer/PastedTextChip'
import { VoiceNoteChip } from '@/features/composer/VoiceNoteChip'
import { fileKind } from '@/features/files/fileKind'
import { PictureViewer } from '@/features/pictures/PictureViewer'
import { shortcutLabels, shortcuts } from '@/features/shell/keyboard'
import { type Attachment, attachmentKind } from '@/model/chat/attachment'
import { Markup } from '@/model/chat/markup'
import { isPasted, shownFileName } from '@/model/chat/pastedText'
import { isVoiceNote } from '@/model/chat/voiceNote'
import type { VoiceNoteRecorder } from '@/model/voice/voiceNoteRecorder'

export function AttachButton({
  phone,
  size,
  onAdd,
  disabled,
  onVoiceNote,
  onDictate,
  onScreen
}: {
  phone: boolean
  size: number
  onAdd: (files: Attachment[]) => void
  disabled?: boolean
  /** Record Voice Note, where a note can go: in a chat, with no call, dictation, edit or note already in the box. */
  onVoiceNote?: (() => void) | null
  /** Dictate, on a wide page: the box's mic, by name. */
  onDictate?: (() => void) | null
  /** Add What's on Screen, on a wide page where the browser shares the screen. */
  onScreen?: (() => void) | null
}) {
  const any = useRef<HTMLInputElement>(null)
  const photos = useRef<HTMLInputElement>(null)
  const camera = useRef<HTMLInputElement>(null)
  const scan = useRef<HTMLInputElement>(null)
  // What's on screen gives the box the keyboard once the picture is in; the closing menu mustn't hand it back to +.
  const leavesFocus = useRef(false)
  const take = async (input: HTMLInputElement | null, scanned = false) => {
    if (!input?.files?.length) return
    const picked = await attachmentsFrom(Array.from(input.files))
    input.value = ''
    onAdd(scanned ? picked.map((file) => ({ ...file, name: scannedName(file.name) })) : picked)
  }
  const inputs = (
    <>
      <input ref={any} type="file" multiple hidden tabIndex={-1} aria-hidden="true" onChange={(event) => void take(event.currentTarget)} />
      <input ref={photos} type="file" accept="image/*" multiple hidden tabIndex={-1} aria-hidden="true" onChange={(event) => void take(event.currentTarget)} />
      <input ref={camera} type="file" accept="image/*" capture="environment" hidden tabIndex={-1} aria-hidden="true" onChange={(event) => void take(event.currentTarget)} />
      <input ref={scan} type="file" accept="image/*" capture="environment" hidden tabIndex={-1} aria-hidden="true" onChange={(event) => void take(event.currentTarget, true)} />
    </>
  )
  const look = cn(roundButton, composerButtonLooks.plain)
  if (phone) {
    return (
      <>
        {inputs}
        <DropdownMenu>
          <DropdownMenuTrigger asChild disabled={disabled}>
            <button type="button" aria-label="Attach" className={look} style={{ width: size, height: size }}>
              <Plus className="size-[18px]" strokeWidth={2} aria-hidden="true" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="start">
            <DropdownMenuItem onSelect={() => photos.current?.click()}>
              <Images aria-hidden="true" />
              Photo Library
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => camera.current?.click()}>
              <Camera aria-hidden="true" />
              Take Photo
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => scan.current?.click()}>
              <ScanLine aria-hidden="true" />
              Scan Document
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => any.current?.click()}>
              <FolderOpen aria-hidden="true" />
              Choose Files
            </DropdownMenuItem>
            {onVoiceNote && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={onVoiceNote}>
                  <AudioLines aria-hidden="true" />
                  Record Voice Note
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </>
    )
  }
  if (onVoiceNote || onScreen || onDictate) {
    return (
      <>
        {inputs}
        <DropdownMenu>
          <Tooltip>
            <TooltipTrigger asChild>
              <DropdownMenuTrigger asChild disabled={disabled}>
                <button type="button" aria-label="Attach" className={look} style={{ width: size, height: size }}>
                  <Plus className="size-[17px]" strokeWidth={2} aria-hidden="true" />
                </button>
              </DropdownMenuTrigger>
            </TooltipTrigger>
            <TooltipContent side="top">Attach</TooltipContent>
          </Tooltip>
          <DropdownMenuContent
            side="top"
            align="start"
            onCloseAutoFocus={(event) => {
              if (!leavesFocus.current) return
              leavesFocus.current = false
              event.preventDefault()
            }}
          >
            <DropdownMenuItem onSelect={() => any.current?.click()}>
              <FolderOpen aria-hidden="true" />
              Choose Files
            </DropdownMenuItem>
            {onVoiceNote && (
              <DropdownMenuItem onSelect={onVoiceNote}>
                <AudioLines aria-hidden="true" />
                Record Voice Note
              </DropdownMenuItem>
            )}
            {onDictate && (
              <DropdownMenuItem onSelect={onDictate}>
                <Mic aria-hidden="true" />
                Dictate
                <DropdownMenuShortcut>{shortcutLabels(shortcuts.dictate)[0]}</DropdownMenuShortcut>
              </DropdownMenuItem>
            )}
            {onScreen && (
              <DropdownMenuItem
                onSelect={() => {
                  leavesFocus.current = true
                  onScreen()
                }}
              >
                <MonitorUp aria-hidden="true" />
                Add What’s on Screen
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </>
    )
  }
  return (
    <>
      {inputs}
      <Tooltip>
        <TooltipTrigger asChild>
          <button type="button" aria-label="Attach Files" disabled={disabled} onClick={() => any.current?.click()} className={look} style={{ width: size, height: size }}>
            <Plus className="size-[17px]" strokeWidth={2} aria-hidden="true" />
          </button>
        </TooltipTrigger>
        <TooltipContent side="top">Attach Files</TooltipContent>
      </Tooltip>
    </>
  )
}

/** What a long paste's chip can do: change its text (empty removes it), or put it back in the message. */
export interface PasteActions {
  save: (attachment: Attachment, text: string) => void
  putBack: (attachment: Attachment, text: string) => void
}

/** Attachments waiting in the message box, each with a button to remove it. */
export function AttachmentChips({
  attachments,
  onRemove,
  pastes,
  voiceNotes,
  onReplace
}: {
  attachments: Attachment[]
  onRemove: (attachment: Attachment) => void
  pastes?: PasteActions | null
  /** What the Bot's speech-to-text heard in a voice note waiting here. */
  voiceNotes?: VoiceNoteRecorder | null
  /** Puts a marked-up picture in its original's place; pictures can be marked up with it. */
  onReplace?: ((attachment: Attachment) => void) | null
}) {
  /** The picture being marked up. */
  const [marking, setMarking] = useState<Attachment | null>(null)
  /** Marked-up pictures' originals and marks, by ID, to carry on from. */
  const [marked, setMarked] = useState<Record<string, { original: Attachment; markup: Markup }>>({})
  /** The picture opened full size, among the others waiting. */
  const [opened, setOpened] = useState<string | null>(null)
  const pictures = attachments.filter((each) => attachmentKind(each) === 'image' && !tooLargeNote(each))
  const showing = useMemo(
    () => ({ pictures: pictures.map((each) => ({ id: each.id, path: each.name, name: each.name, profile: null, author: null, date: null, itemId: null, blob: each.data })), start: Math.max(pictures.findIndex((each) => each.id === opened), 0), chatName: '', contactId: '' }),
    // Its pictures are those waiting as it opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [opened]
  )
  const before = marking ? marked[marking.id] : undefined
  return (
    <>
      {opened !== null && pictures.length > 0 && <PictureViewer showing={showing} close={() => setOpened(null)} />}
      {marking && onReplace && (
        <MarkupDialog
          original={before?.original ?? marking}
          markup={before?.markup ?? new Markup()}
          onClose={() => setMarking(null)}
          done={(copy, markup) => {
            const original = before?.original ?? marking
            // The marked-up copy in the picture's place, or the original back when the marks were all taken away.
            onReplace(copy ?? original)
            setMarked(({ [marking.id]: _, ...rest }) => (copy ? { ...rest, [copy.id]: { original, markup } } : rest))
          }}
        />
      )}
      <ul className="thin-scroll flex gap-2 overflow-x-auto px-1 pt-1" aria-label="Files to send">
        {attachments.map((attachment) => (
          <li key={attachment.id} className="relative shrink-0">
            {pastes && isPasted(attachment.name) ? (
              <PastedTextChip attachment={attachment} save={(text) => pastes.save(attachment, text)} putBack={(text) => pastes.putBack(attachment, text)} />
            ) : isVoiceNote(attachment.name) ? (
              <VoiceNoteChip attachment={attachment} recorder={voiceNotes ?? null} />
            ) : (
              <AttachmentTile attachment={attachment} onOpen={() => setOpened(attachment.id)} />
            )}
            {onReplace && attachmentKind(attachment) === 'image' && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    aria-label={`Mark Up ${attachment.name}`}
                    aria-description="Draw on it and add numbered notes"
                    onClick={() => setMarking(attachment)}
                    className="absolute -right-1 -bottom-1 grid size-[18px] cursor-pointer place-items-center rounded-full bg-primary text-primary-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                  >
                    <Pencil className="size-2.5" strokeWidth={3} aria-hidden="true" />
                  </button>
                </TooltipTrigger>
                <TooltipContent side="top">Mark up {attachment.name}</TooltipContent>
              </Tooltip>
            )}
            <button
              type="button"
              aria-label={`Remove ${isVoiceNote(attachment.name) ? 'voice note' : shownFileName(attachment.name)}`}
              onClick={() => onRemove(attachment)}
              className="absolute -top-1 -right-1 grid size-[18px] cursor-pointer place-items-center rounded-full bg-primary text-primary-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              <X className="size-2.5" strokeWidth={3} aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
    </>
  )
}

/** One waiting file: an image as a thumbnail, anything else by name. A file the gateway would refuse says so. */
function AttachmentTile({ attachment, onOpen }: { attachment: Attachment; onOpen: () => void }) {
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
