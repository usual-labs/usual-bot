/**
 * Port of UsualUI/BringOver/BringOverFlow.swift: "I'm moving from another bot". Pick the old bot,
 * then what each needs. Hermes's importer (`hermes migrate`) does the work, run by the main Bot in
 * its chat, where each command asks first. Grok Bot's files are read here for the preview.
 *
 * `bringOverRequests.open()` shows it over the app (Settings' row, the Welcome's "moving from
 * another bot"); `BringOverFlow` is the flow itself, for a caller that shows it before Hermes is
 * connected and passes its own Connect and Get Hermes.
 */
import { ChevronRight } from 'lucide-react'
import { GrokBotPreviewPage, GrokBotSteps } from '@/features/bringOver/BringOverGrokBot'
import { LocalBotPage, WrittenDownPage } from '@/features/bringOver/BringOverPages'
import { SheetForm } from '@/features/profile/SheetForm'
import { uuid } from '@/gateway/json'
import { type BringOverSource, bringOverSources, sourceName } from '@/model/bringOver/bringOverSource'
import { GrokBotPreview, type GrokBotProblem, type GrokBotReading, readGrokBotExport } from '@/model/bringOver/grokBotExport'
import type { Attachment } from '@/model/chat/attachment'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { Observable, useModel } from '@/model/observable'

export type BringOverPage = { kind: 'sources' } | { kind: 'grokBot' } | { kind: 'grokPreview' } | { kind: 'local'; source: BringOverSource } | { kind: 'other' }

/** A Grok Bot export file and what reading it found. */
export interface ExportFile {
  id: string
  attachment: Attachment
  result: GrokBotReading
}

/** Where Bring Over is, and what's been added, kept by whoever shows it, so the flow carries on where it was after Hermes is connected or the sheet comes back. */
export class BringOverProgress extends Observable {
  page: BringOverPage = { kind: 'sources' }
  exports: ExportFile[] = []
  /** What the old bot wrote down, pasted, for Something Else. */
  writtenDown = ''
  /** What it wrote down, as files. */
  writtenFiles: Attachment[] = []
  sending = false
  problem: string | null = null

  go(page: BringOverPage) {
    this.problem = null
    this.page = page
    this.changed()
  }

  /** Back to the start, for the next time. */
  reset() {
    this.page = { kind: 'sources' }
    this.exports = []
    this.writtenDown = ''
    this.writtenFiles = []
    this.sending = false
    this.problem = null
    this.changed()
  }

  /** Reads each file as an export and adds it, leaving out one already added. */
  async addExports(attachments: Attachment[]) {
    for (const attachment of attachments) {
      if (this.exports.some((file) => file.attachment.name === attachment.name)) continue
      const result = readGrokBotExport(await attachment.data.text(), attachment.name)
      if (this.exports.some((file) => file.attachment.name === attachment.name)) continue
      this.exports = [...this.exports, { id: uuid(), attachment, result }]
      this.changed()
    }
  }

  removeExport(id: string) {
    this.exports = this.exports.filter((file) => file.id !== id)
    this.changed()
  }

  setWrittenDown(text: string) {
    this.writtenDown = text
    this.changed()
  }

  addWrittenFiles(files: Attachment[]) {
    this.writtenFiles = [...this.writtenFiles, ...files]
    this.changed()
  }

  removeWrittenFile(id: string) {
    this.writtenFiles = this.writtenFiles.filter((file) => file.id !== id)
    this.changed()
  }

  /** What the readable files bring over. */
  get preview(): GrokBotPreview {
    return new GrokBotPreview(this.exports.flatMap((file) => (file.result.ok ? file.result.bots : [])))
  }

  /** Files Hermes would refuse, with why. */
  get refused(): Array<{ name: string; problem: GrokBotProblem }> {
    return this.exports.flatMap((file) => (file.result.ok ? [] : [{ name: file.attachment.name, problem: file.result.problem }]))
  }

  get readable(): Attachment[] {
    return this.exports.filter((file) => file.result.ok).map((file) => file.attachment)
  }

  /** Sends with `perform`, saying what went wrong; `opened` gets the Bot whose chat to open. */
  async send(perform: () => Promise<Contact>, opened: (id: string) => void) {
    if (this.sending) return
    this.problem = null
    this.sending = true
    this.changed()
    try {
      opened((await perform()).id)
    } catch (error) {
      this.problem = error instanceof Error ? error.message : String(error)
    } finally {
      this.sending = false
      this.changed()
    }
  }
}

export interface BringOverFlowProps {
  /** The gateway in use; null before Hermes is connected. */
  gateway: GatewayModel | null
  progress: BringOverProgress
  /** Before Hermes is connected: the caller's way to connect, and to get Hermes. */
  connect?: () => void
  getHermes?: () => void
  /** A message went to the main Bot: open its chat. Bring Over is done. */
  opened: (id: string) => void
  close: () => void
}

export function BringOverFlow(props: BringOverFlowProps) {
  const { progress } = props
  useModel(progress)
  const page = progress.page
  switch (page.kind) {
    case 'sources':
      return <Sources progress={progress} close={props.close} />
    case 'grokBot':
      return <GrokBotSteps {...props} />
    case 'grokPreview':
      return <GrokBotPreviewPage {...props} />
    case 'local':
      return <LocalBotPage {...props} source={page.source} />
    case 'other':
      return <WrittenDownPage {...props} />
  }
}

function Sources({ progress, close }: { progress: BringOverProgress; close: () => void }) {
  return (
    <SheetForm title="Where are you coming from?" description="Hermes brings over your Bots, what they know, their skills and routines." cancel={close}>
      <ul className="grid grid-cols-2 gap-2">
        {bringOverSources.map((source) => (
          <li key={source}>
            <button
              type="button"
              onClick={() => progress.go(source === 'grok-bot' ? { kind: 'grokBot' } : { kind: 'local', source })}
              aria-description="Shows how to bring it over"
              className="flex h-full w-full cursor-pointer items-center gap-2.5 rounded-2xl border border-border bg-surface p-3 text-left outline-none hover:bg-selection focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              {/* Names only, never logos. */}
              <span aria-hidden="true" className="flex size-[30px] shrink-0 items-center justify-center rounded-lg bg-secondary-ink text-[14px] font-bold text-surface">
                {sourceName(source).charAt(0)}
              </span>
              {/* A long name wraps on a phone; the Mac shrinks it instead. */}
              <span className="min-w-0 text-[15px] leading-snug font-medium text-ink">{sourceName(source)}</span>
            </button>
          </li>
        ))}
      </ul>
      <button
        type="button"
        onClick={() => progress.go({ kind: 'other' })}
        className="flex w-full cursor-pointer items-center gap-2 rounded-xl border border-border bg-surface px-3.5 py-2.5 text-left outline-none hover:bg-selection focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-[14px] text-ink">Something else</span>
          <span className="text-[13px] text-secondary-ink">Your old bot writes down what it knows</span>
        </span>
        <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-secondary-ink" />
      </button>
    </SheetForm>
  )
}

/** Bring Over over the app: asked for by Settings' row, or the Welcome's "moving from another bot". One at a time. */
class BringOverRequests extends Observable {
  shown = false
  /** Kept while it's closed, so it opens where it was; reset once a message went or it was cancelled. */
  readonly progress = new BringOverProgress()

  open() {
    if (this.shown) return
    this.shown = true
    this.changed()
  }

  close() {
    if (!this.shown) return
    this.shown = false
    this.progress.reset()
    this.changed()
  }
}

export const bringOverRequests = new BringOverRequests()

/** Opens Bring Over over the app, on the gateway in use. For the Welcome's "moving from another bot". */
export function openBringOver() {
  bringOverRequests.open()
}
