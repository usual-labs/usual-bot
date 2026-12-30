/**
 * A file from a chat in the side pane (over the whole page on a phone): an image, a PDF, a Markdown
 * document, plain text or code, audio or video, with Share and Save As (Download in a browser).
 * The file comes down whole first, and is shown from this app's copy: the gateway's download is typed
 * `application/octet-stream`, which a page would only offer to save. Anything else is a file to download.
 */
import { Download, LoaderCircle, RotateCw, Share, X } from 'lucide-react'
import { memo, useEffect, useState } from 'react'
import { Streamdown } from 'streamdown'
import { IconButton } from '@/components/IconButton'
import { Button } from '@/components/ui/button'
import { CodeView } from '@/features/files/CodeView'
import { canShareFile, saveAsLabel, saveFile, shareFile } from '@/features/files/fileActions'
import { fileKind, type FileKind } from '@/features/files/fileKind'
import { FileProblem, loadFile } from '@/features/files/fileSource'
import { fileIcons } from '@/features/pane/tabWords'
import { describeError } from '@/gateway/errors'
import { profileOf } from '@/model/contact'
import { type ShownFile, tabKey } from '@/model/pane/tabs'
import { useGateway, useRoom } from '@/model/react'
import { roomFileData } from '@/model/rooms/roomFiles'

/** Text past this shows its start, with a note: a browser can't lay out a gigabyte log. */
const textLimit = 2 * 1024 * 1024

type Phase = { kind: 'loading' } | { kind: 'waiting' } | { kind: 'ready'; url: string; blob: Blob; text: string | null; cut: boolean } | { kind: 'failed'; message: string }

/** `onClose` on a phone, where it covers the page; a tab has its own way out. */
export function FileViewer({ gatewayId, file, contactId, onClose }: { gatewayId: string; file: ShownFile; contactId: string; onClose?: () => void }) {
  const gateway = useGateway(gatewayId)
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const room = useRoom(file.kind === 'roomFile' ? contactId : null)
  const sent = file.kind === 'roomFile' && room ? ([...room.state.files.values()].flat().find((item) => item.attachmentId === file.id) ?? null) : null
  const kind = fileKind(file.name, sent?.mime)
  const contact = gateway?.contact(contactId) ?? null
  // Whose files a gateway path names: the chat's Bot, or in a room the member who named it.
  const profile = file.kind === 'file' ? (file.profile ?? (contact?.kind === 'agent' ? profileOf(contact) : null)) : null
  const sessionId = contact?.chatId ?? null
  const isDemo = gateway?.isDemo ?? false
  // A tab that's back with the app is here before its room is read, or the gateway reached. Once it could be read, losing the gateway changes nothing.
  const [canRead, setCanRead] = useState(false)
  if (!canRead && (file.kind === 'roomFile' ? sent !== null || room?.phase !== 'loading' : isDemo || gateway?.linkState.isOnline)) setCanRead(true)
  const key = [tabKey(file), profile, attempt, canRead, sent === null].join('\u0000')

  useEffect(() => {
    const controller = new AbortController()
    let url: string | null = null
    setPhase({ kind: canRead ? 'loading' : 'waiting' })
    if (!canRead) return
    const bytes =
      file.kind === 'file'
        ? loadFile({ gatewayId, file, profile, sessionId, isDemo, signal: controller.signal })
        : room && sent
          ? roomFileData(room, sent)
          : Promise.reject(new FileProblem('Usual Bot couldn’t find this file in the room.'))
    void bytes.then(
      async (blob) => {
        let text: string | null = null
        let cut = false
        if (kind === 'markdown' || kind === 'text') {
          cut = blob.size > textLimit
          text = await blob.slice(0, textLimit).text()
        }
        if (controller.signal.aborted) return
        url = URL.createObjectURL(blob)
        setPhase({ kind: 'ready', url, blob, text, cut })
      },
      (error: unknown) => {
        if (!controller.signal.aborted) setPhase({ kind: 'failed', message: describeError(error) })
      }
    )
    return () => {
      controller.abort()
      if (url) URL.revokeObjectURL(url)
    }
    // `file` is read through `key`: a new object for the same file isn't a new file.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gatewayId, key, isDemo])

  const Icon = fileIcons[kind]
  return (
    <section aria-label={file.name} className="flex h-full min-h-0 flex-col bg-pane" data-slot="file-viewer">
      <header className="flex min-h-12 items-center gap-1 border-b border-border py-1.5 pr-2 pl-4">
        <Icon className="size-4 shrink-0 text-secondary-ink" aria-hidden="true" />
        <h2 className="ml-1 min-w-0 flex-1 truncate text-[14px] font-semibold text-ink" title={file.name}>
          {file.name}
        </h2>
        {phase.kind === 'ready' && (
          <>
            {canShareFile(phase.blob, file.name) && <IconButton look="plain" size={32} icon={Share} label={`Share ${file.name}`} tip="Share" onClick={() => void shareFile(phase.blob, file.name)} />}
            <IconButton look="plain" size={32} icon={Download} label={`${saveAsLabel} ${file.name}`} tip={saveAsLabel} onClick={() => saveFile(phase.blob, file.name)} />
          </>
        )}
        {onClose && <IconButton look="plain" size={32} icon={X} label="Close" onClick={onClose} />}
      </header>
      <div className="relative min-h-0 flex-1 overflow-auto">
        {phase.kind === 'loading' && (
          <div className="flex h-full items-center justify-center" role="status" aria-label={`Loading ${file.name}`}>
            <LoaderCircle className="size-4 animate-spin text-secondary-ink" aria-hidden="true" />
          </div>
        )}
        {phase.kind === 'waiting' && <Note text={file.kind === 'roomFile' ? 'Looking for this file in the room…' : 'This file opens once your gateway is connected.'} />}
        {phase.kind === 'failed' && (
          <div className="flex h-full flex-col items-center justify-center gap-2.5 px-8 text-center text-[13px] text-secondary-ink">
            <p role="alert">{phase.message}</p>
            <Button type="button" variant="outline" size="sm" onClick={() => setAttempt((value) => value + 1)}>
              <RotateCw aria-hidden="true" />
              Try Again
            </Button>
          </div>
        )}
        {phase.kind === 'ready' && <Shown kind={kind} name={file.name} phase={phase} />}
      </div>
    </section>
  )
}

function brokenWords(kind: FileKind): string {
  const who = 'Usual Bot'
  return `${who} can’t ${kind === 'image' ? 'show this image' : 'play this file'}. You can still save it.`
}

/** Drawn again only for another file: the Bots' news reaches the viewer many times a second. */
const Shown = memo(function Shown({ kind, name, phase }: { kind: FileKind; name: string; phase: Extract<Phase, { kind: 'ready' }> }) {
  const [broken, setBroken] = useState(false)
  if (broken) return <Note text={brokenWords(kind)} />
  switch (kind) {
    case 'image':
      return (
        <div className="flex min-h-full items-center justify-center p-4">
          <img src={phase.url} alt={`Image ${name}`} className="max-h-full max-w-full object-contain" onError={() => setBroken(true)} />
        </div>
      )
    case 'pdf':
      // The browser's own PDF viewer: pages, zoom, search and its screen reader support.
      return <iframe src={phase.url} title={name} className="absolute inset-0 size-full border-0 bg-window" />
    case 'audio':
      return (
        <div className="flex min-h-full items-center justify-center p-6">
          <audio src={phase.url} controls className="w-full max-w-md" aria-label={name} onError={() => setBroken(true)} />
        </div>
      )
    case 'video':
      return (
        <div className="flex min-h-full items-center justify-center bg-terminal-background p-2">
          <video src={phase.url} controls playsInline className="max-h-full max-w-full" aria-label={name} onError={() => setBroken(true)} />
        </div>
      )
    case 'markdown':
      return (
        <>
          {phase.cut && <CutNote />}
          <article className="message-text px-5 pt-2 pb-6 text-ink select-text [&_a]:text-new-line [&_a]:underline [&_blockquote]:border-l-2 [&_blockquote]:border-border [&_blockquote]:pl-3 [&_blockquote]:text-secondary-ink [&_code]:rounded [&_code]:bg-code-fill [&_code]:px-1 [&_code]:font-mono [&_code]:text-[0.9em] [&_h1]:mt-4 [&_h1]:mb-2 [&_h1]:text-[1.6em] [&_h1]:font-semibold [&_h2]:mt-4 [&_h2]:mb-2 [&_h2]:text-[1.3em] [&_h2]:font-semibold [&_h3]:mt-3 [&_h3]:mb-1.5 [&_h3]:font-semibold [&_li]:my-0.5 [&_ol]:list-decimal [&_ol]:pl-6 [&_p]:my-2 [&_table]:my-2 [&_td]:border [&_td]:border-border [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:border-border [&_th]:px-2 [&_th]:py-1 [&_ul]:list-disc [&_ul]:pl-6">
            <Streamdown mode="static">{phase.text ?? ''}</Streamdown>
          </article>
        </>
      )
    case 'text':
      return (
        <>
          {phase.cut && <CutNote />}
          <CodeView text={phase.text ?? ''} name={name} />
        </>
      )
    case 'other':
      return <Note text={`Usual Bot can’t show this kind of file. Save it to open it in another app.`} />
  }
})

function CutNote() {
  return <p className="border-b border-border bg-bubble px-4 py-2 text-[12px] text-secondary-ink">Showing the first 2 MB. Save the file to see the rest.</p>
}

function Note({ text }: { text: string }) {
  return <p className="flex h-full items-center justify-center px-8 text-center text-[13px] text-secondary-ink">{text}</p>
}
