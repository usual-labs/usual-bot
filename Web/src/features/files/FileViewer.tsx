/**
 * Port of UsualUI/Files/FileViewer.swift.
 *
 * A file from a chat beside the conversation (the whole page on a phone): an image, a PDF, a
 * Markdown document, plain text or code, audio or video, with Download. The file comes down whole
 * first, as the Mac's does, and is shown from this browser's copy: the gateway's download is
 * typed `application/octet-stream`, which a browser would only offer to save. Anything else is a
 * file to download.
 */
import { Download, FileText, FileImage, FileAudio, FileVideo, File as FileIcon, LoaderCircle, RotateCw, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Streamdown } from 'streamdown'
import { Button } from '@/components/ui/button'
import { Tip } from '@/components/ui/tooltip'
import { CodeView } from '@/features/files/CodeView'
import { fileKind, type FileKind } from '@/features/files/fileKind'
import { loadFile, type ViewedFile } from '@/features/files/fileSource'
import { describeError } from '@/gateway/errors'
import { profileOf } from '@/model/contact'
import { useGateway } from '@/model/react'

/** Text past this shows its start, with a note: a browser can't lay out a gigabyte log. */
const textLimit = 2 * 1024 * 1024

type Phase = { kind: 'loading' } | { kind: 'ready'; url: string; text: string | null; cut: boolean } | { kind: 'failed'; message: string }

const icons: Record<FileKind, typeof FileIcon> = { image: FileImage, pdf: FileText, markdown: FileText, text: FileText, audio: FileAudio, video: FileVideo, other: FileIcon }

/**
 * Takes the keyboard when the file opens, so Esc reaches it, and gives it back where it was when it
 * closes, unless you've moved on.
 */
function useReturningFocus() {
  const panel = useRef<HTMLElement>(null)
  useEffect(() => {
    const element = panel.current
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null
    element?.focus({ preventScroll: true })
    return () => {
      const focus = document.activeElement
      const lost = focus === null || focus === document.body || (element?.contains(focus) ?? false)
      if (lost && before?.isConnected) before.focus({ preventScroll: true })
    }
  }, [])
  return panel
}

const blobIds = new WeakMap<Blob, number>()
let nextBlobId = 0

/** The same bytes, the same file: another object for them isn't another file. */
function blobId(blob: Blob): number {
  let id = blobIds.get(blob)
  if (id === undefined) blobIds.set(blob, (id = ++nextBlobId))
  return id
}

export function FileViewer(props: { gatewayId: string; file: ViewedFile; onClose: () => void; contactId?: string | null }) {
  const { gatewayId, file, onClose } = props
  const gateway = useGateway(gatewayId)
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const kind = fileKind(file.name, file.mime)
  // Whose files a gateway path names: the chat's Bot, or the gateway's own in a room.
  const contactId = props.contactId === undefined ? (gateway?.visibleContactId ?? null) : props.contactId
  const contact = contactId ? (gateway?.contact(contactId) ?? null) : null
  const profile = contact && contact.kind === 'agent' ? profileOf(contact) : null
  const sessionId = contact?.chatId ?? null
  const isDemo = gateway?.isDemo ?? false
  const panel = useReturningFocus()
  const key = useMemo(() => [file.path, file.data ? blobId(file.data) : '', file.name, profile, attempt].join('\u0000'), [file.path, file.data, file.name, profile, attempt])

  useEffect(() => {
    const controller = new AbortController()
    let url: string | null = null
    setPhase({ kind: 'loading' })
    void loadFile({ gatewayId, file, profile, sessionId, isDemo, signal: controller.signal }).then(
      async (blob) => {
        let text: string | null = null
        let cut = false
        if (kind === 'markdown' || kind === 'text') {
          cut = blob.size > textLimit
          text = await blob.slice(0, textLimit).text()
        }
        if (controller.signal.aborted) return
        url = URL.createObjectURL(blob)
        setPhase({ kind: 'ready', url, text, cut })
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

  const Icon = icons[kind]
  return (
    <section
      ref={panel}
      tabIndex={-1}
      aria-label={file.name}
      className="flex h-full min-h-0 flex-col bg-pane outline-none"
      data-slot="file-viewer"
      onKeyDown={(event) => {
        // Esc closes it, as Done closes the Mac's file sheet; a PDF or a player keeps its own keys.
        if (event.key !== 'Escape' || event.defaultPrevented) return
        event.preventDefault()
        onClose()
      }}
    >
      <header className="flex min-h-12 items-center gap-2 border-b border-border py-1.5 pr-2 pl-4">
        <Icon className="size-4 shrink-0 text-secondary-ink" aria-hidden="true" />
        <h2 className="min-w-0 flex-1 truncate text-[14px] font-semibold text-ink" title={file.name}>
          {file.name}
        </h2>
        {phase.kind === 'ready' && (
          <Tip text={`Download ${file.name}`} side="bottom">
            <Button asChild variant="ghost" size="icon-sm">
              <a href={phase.url} download={file.name} aria-label={`Download ${file.name}`}>
                <Download aria-hidden="true" />
              </a>
            </Button>
          </Tip>
        )}
        <Tip text="Close" side="bottom">
          <Button type="button" variant="ghost" size="icon-sm" aria-label="Close" onClick={onClose}>
            <X aria-hidden="true" />
          </Button>
        </Tip>
      </header>
      <div className="relative min-h-0 flex-1 overflow-auto">
        {phase.kind === 'loading' && (
          <div className="flex h-full items-center justify-center" role="status" aria-label={`Loading ${file.name}`}>
            <LoaderCircle className="size-4 animate-spin text-secondary-ink" aria-hidden="true" />
          </div>
        )}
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

function Shown({ kind, name, phase }: { kind: FileKind; name: string; phase: Extract<Phase, { kind: 'ready' }> }) {
  const [broken, setBroken] = useState(false)
  if (broken) return <Note text={kind === 'image' ? 'This isn’t an image this browser can show. You can still download it.' : 'This browser can’t play this file. You can still download it.'} />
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
      return <Note text="Usual Bot can’t show this kind of file. Download it to open it in another app." />
  }
}

function CutNote() {
  return <p className="border-b border-border bg-bubble px-4 py-2 text-[12px] text-secondary-ink">Showing the first 2 MB. Download the file to see the rest.</p>
}

function Note({ text }: { text: string }) {
  return <p className="flex h-full items-center justify-center px-8 text-center text-[13px] text-secondary-ink">{text}</p>
}
