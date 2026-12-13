/**
 * Port of UsualUI/Thread/ExportChatSheet.swift: saves a Bot Chat as Hermes renders it, Markdown, a
 * web page or JSON, with secrets hidden or not. Where the Mac shows its save panel, the browser
 * downloads the file. Bot Chats only (`chatExport.ts`).
 */
import { useId, useState } from 'react'
import { announce } from '@/components/announce'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Switch } from '@/components/ui/switch'
import { describeError } from '@/gateway/errors'
import { SheetForm, SheetSection } from '@/features/profile/SheetForm'
import type { ShellUI } from '@/features/shell/ShellContext'
import { useShortcut } from '@/features/shell/useShortcuts'
import { local } from '@/lib/storage'
import type { ChatThread } from '@/model/chat/ChatThread'
import { type ChatExportFormat, chatExportFormats, exportChat, exportFileName, exportMimeTypes, exportUnavailable, offersExport } from '@/model/chat/chatExport'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'

const formatKey = 'exportFormat'

const formatTitles: Record<ChatExportFormat, string> = { markdown: 'Markdown', html: 'Web Page (HTML)', json: 'JSON' }
const formatNotes: Record<ChatExportFormat, string> = {
  markdown: 'Plain text with headings, for notes apps and editors.',
  html: 'A page any browser opens.',
  json: 'Every message and tool call, for other apps to read.'
}

export function askExportChat(shell: ShellUI, gateway: GatewayModel, contact: Contact, thread: ChatThread) {
  shell.showDialog((close) => <ExportChatSheet gateway={gateway} contact={contact} thread={thread} close={close} />)
}

/** ⌃⇧⌘E (Ctrl+Alt+Shift+E elsewhere), File ▸ Export Chat… on the Mac, while a Bot Chat is on screen. */
export function useExportShortcut(shell: ShellUI, gateway: GatewayModel, contact: Contact, thread: ChatThread) {
  useShortcut('exportChat', () => {
    if (!offersExport(gateway, thread)) return false
    askExportChat(shell, gateway, contact, thread)
  })
}

function ExportChatSheet({ gateway, contact, thread, close }: { gateway: GatewayModel; contact: Contact; thread: ChatThread; close: () => void }) {
  useModel(thread)
  const [format, setFormat] = useState<ChatExportFormat>(() => {
    const kept = local.get(formatKey)
    return chatExportFormats.includes(kept as ChatExportFormat) ? (kept as ChatExportFormat) : 'markdown'
  })
  // On for every export, unless you turn it off for this one: a chat can hold keys pasted into it.
  const [hidesSecrets, setHidesSecrets] = useState(true)
  const [exporting, setExporting] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const formatId = useId()
  const secretsId = useId()
  const unavailable = exportUnavailable(gateway, thread)
  const status = problem ?? unavailable ?? (thread.state.isRunning ? `${contact.name} is still replying. The file has what’s saved so far.` : null)

  const start = () => {
    setProblem(null)
    setExporting(true)
    exportChat(gateway, thread, format, hidesSecrets).then(
      (done) => {
        download(done.content, exportFileName(done.format, contact.name), exportMimeTypes[done.format])
        announce('Chat exported')
        close()
      },
      (error: unknown) => {
        setExporting(false)
        setProblem(describeError(error))
      }
    )
  }

  return (
    <SheetForm title="Export Chat" description={`Saves your chat with ${contact.name} as a file.`} cancel={close} action={{ title: 'Export', enabled: unavailable === null, perform: start }} busy={exporting ? 'Exporting…' : null}>
      <SheetSection title={<span id={formatId}>Format</span>} footer={formatNotes[format]}>
        <RadioGroup
          aria-labelledby={formatId}
          value={format}
          onValueChange={(value) => {
            setFormat(value as ChatExportFormat)
            local.set(formatKey, value)
            setProblem(null)
          }}
        >
          {chatExportFormats.map((option) => (
            <FormatOption key={option} value={option} label={formatTitles[option]} />
          ))}
        </RadioGroup>
      </SheetSection>
      <SheetSection
        footer={
          hidesSecrets
            ? 'Hermes masks the keys, tokens and passwords it recognises. Read the file before you share it: it may miss some.'
            : 'The file has everything in the chat, keys and passwords included.'
        }
      >
        <div className="flex items-center justify-between gap-3">
          <Label htmlFor={secretsId} className="font-normal">
            Hide secrets
          </Label>
          <Switch id={secretsId} checked={hidesSecrets} onCheckedChange={setHidesSecrets} />
        </div>
      </SheetSection>
      {status && (
        <p className={problem ? 'text-[13px] text-ink' : 'text-[13px] text-secondary-ink'} role={problem ? 'alert' : undefined}>
          {status}
        </p>
      )}
    </SheetForm>
  )
}

function FormatOption({ value, label }: { value: string; label: string }) {
  const id = useId()
  return (
    <div className="flex items-center gap-2">
      <RadioGroupItem id={id} value={value} />
      <Label htmlFor={id} className="font-normal">
        {label}
      </Label>
    </div>
  )
}

/** Hands the file to the browser to save, as the Mac's save panel would. The copy holds the whole chat, maybe with its secrets, so it's let go of once the browser has it. */
function download(content: string, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.style.display = 'none'
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
