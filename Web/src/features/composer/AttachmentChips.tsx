/**
 * The + at the start of the message box: a menu of what to add. On a phone's width it's Photo Library,
 * Take Photo, Scan Document and Choose Files; on a wide page Choose Files, and what the Mac has of its own
 * (`macAttach.ts`). Nothing about voice: that's the mic's (`MicButton`). Files
 * waiting in the box show as tiles above the text, each with a button to remove it; an image as its
 * thumbnail, a video as a still with its length, a long paste as its first line (`PastedTextChip`), and a voice note with what was
 * heard in it (`VoiceNoteChip`). A picture's pencil marks it up before it goes (`MarkupDialog`).
 */
import { AppWindowMac, Camera, FolderOpen, Images, MonitorUp, Pencil, Plus, ScanLine, SquareDashed, X } from 'lucide-react'
import { Fragment, useMemo, useRef, useState } from 'react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { attachmentsFrom, scannedName, tooLargeNote } from '@/features/composer/attachments'
import { AttachmentTile } from '@/features/composer/AttachmentTile'
import { composerButtonLooks, roundButton } from '@/features/composer/ComposerButtons'
import type { MacAttach } from '@/features/composer/macAttach'
import { MarkupDialog } from '@/features/composer/MarkupDialog'
import { PastedTextChip } from '@/features/composer/PastedTextChip'
import { VoiceNoteChip } from '@/features/composer/VoiceNoteChip'
import { PictureViewer } from '@/features/pictures/PictureViewer'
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
  mac
}: {
  phone: boolean
  size: number
  onAdd: (files: Attachment[]) => void
  disabled?: boolean
  /** What the Mac adds to it, on a wide page. */
  mac?: MacAttach | null
}) {
  const any = useRef<HTMLInputElement>(null)
  const photos = useRef<HTMLInputElement>(null)
  const camera = useRef<HTMLInputElement>(null)
  const scan = useRef<HTMLInputElement>(null)
  // What the Mac adds gives the box the keyboard once it's in; the closing menu mustn't hand it back to +.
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
      <input ref={photos} type="file" accept="image/*,video/*" multiple hidden tabIndex={-1} aria-hidden="true" onChange={(event) => void take(event.currentTarget)} />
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
          </DropdownMenuContent>
        </DropdownMenu>
      </>
    )
  }
  const leaving = (then: () => void) => () => {
    leavesFocus.current = true
    then()
  }
  return (
    <>
      {inputs}
      <DropdownMenu onOpenChange={(opens) => opens && mac?.look()}>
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
          {mac?.choosePhotos && (
            <DropdownMenuItem onSelect={leaving(mac.choosePhotos)}>
              <Images aria-hidden="true" />
              Choose Photos
            </DropdownMenuItem>
          )}
          {(mac?.pictureArea || mac?.pictureAny) && <DropdownMenuSeparator />}
          {mac?.pictureArea && (
            <DropdownMenuItem onSelect={leaving(mac.pictureArea)}>
              <SquareDashed aria-hidden="true" />
              Picture of an Area
            </DropdownMenuItem>
          )}
          {mac?.views ? (
            <DropdownMenuSub>
              <DropdownMenuSubTrigger className="gap-2">
                <AppWindowMac className="size-4 text-muted-foreground" aria-hidden="true" />
                Picture of a Window
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="max-w-[280px]">
                {mac.views.map((view, index) => (
                  <Fragment key={view.id}>
                    {view.kind === 'screen' && index > 0 && mac.views![index - 1]!.kind === 'window' && <DropdownMenuSeparator />}
                    <DropdownMenuItem onSelect={leaving(() => mac.picture(view))}>
                      {view.icon ? <img src={view.icon} alt="" className="size-4 shrink-0" /> : view.kind === 'screen' ? <MonitorUp aria-hidden="true" /> : <AppWindowMac aria-hidden="true" />}
                      <span className="truncate">{view.name}</span>
                    </DropdownMenuItem>
                  </Fragment>
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          ) : (
            mac?.pictureAny && (
              <DropdownMenuItem onSelect={leaving(mac.pictureAny)}>
                <AppWindowMac aria-hidden="true" />
                Picture of a Window
              </DropdownMenuItem>
            )
          )}
        </DropdownMenuContent>
      </DropdownMenu>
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
                    className="absolute -right-1 -bottom-1 grid size-[18px] place-items-center rounded-full bg-primary hover:bg-primary/80 text-primary-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                  >
                    <Pencil className="size-2.5" strokeWidth={3} aria-hidden="true" />
                  </button>
                </TooltipTrigger>
                <TooltipContent side="top">Mark Up</TooltipContent>
              </Tooltip>
            )}
            <button
              type="button"
              aria-label={`Remove ${isVoiceNote(attachment.name) ? 'voice note' : shownFileName(attachment.name)}`}
              onClick={() => onRemove(attachment)}
              className="absolute -top-1 -right-1 grid size-[18px] place-items-center rounded-full bg-primary hover:bg-primary/80 text-primary-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              <X className="size-2.5" strokeWidth={3} aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
    </>
  )
}
