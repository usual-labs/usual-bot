/**
 * Port of UsualUI/Report/ReportProblemView.swift: a short form that shows everything a report
 * sends, and sends nothing until you choose: Save (a download), Copy, or a GitHub issue opened in a
 * new tab for you to read and submit. There's no upload.
 *
 * Usual Bot Desktop offers a picture of its window, and Share. A browser has neither: a page can't
 * picture itself without asking for the screen.
 */
import type { DesktopAbout } from '@shared/desktop'
import { FileText, KeyRound, Network } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { reportRequests } from '@/features/report/reportRequests'
import { SettingsSection, SettingsToggle } from '@/features/settings/parts'
import { useModel } from '@/model/observable'
import type { ErrorCode } from '@/model/report/errorCode'
import { problemReport, reportedHermesVersion, reportIssue, reportSections, reportText } from '@/model/report/problemReport'
import { useApp } from '@/model/react'
import { desktop, isDesktop, newTab } from '@/lib/desktop'
import { cn } from '@/lib/utils'

/** Follows `reportRequests`: mounted once, over the app and the connect screen. */
export function ReportProblemHost() {
  const requests = useModel(reportRequests)
  const shown = requests.shown
  return (
    <Dialog open={shown !== null} onOpenChange={(open) => !open && requests.close()}>
      <DialogContent className="max-h-[min(720px,calc(100%-32px))] overflow-y-auto bg-floating shadow-float sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Report a Problem</DialogTitle>
          <DialogDescription>Everything the report includes is below. Nothing leaves {isDesktop ? 'this Mac' : 'this page'} until you choose how to send it.</DialogDescription>
        </DialogHeader>
        {shown && <ReportForm code={shown.code} screenshot={shown.screenshot} />}
      </DialogContent>
    </Dialog>
  )
}

const textName = 'Usual Bot problem report.txt'
const pictureName = 'Usual Bot window.png'

function save(file: Blob, name: string) {
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** The window as it was when you asked, left out until you say so. */
function Screenshot({ data, included, onChange }: { data: Uint8Array; included: boolean; onChange: (included: boolean) => void }) {
  const [url, setURL] = useState<string | null>(null)
  useEffect(() => {
    const made = URL.createObjectURL(new Blob([data as BlobPart], { type: 'image/png' }))
    setURL(made)
    return () => URL.revokeObjectURL(made)
  }, [data])
  return (
    <SettingsSection title="Screenshot" footer="It shows the window, chats included, with nothing taken out. Share and Save include it; a GitHub issue doesn’t.">
      <SettingsToggle label="Include this screenshot" checked={included} onChange={onChange} />
      {url && (
        <div className="flex justify-center p-3">
          <img src={url} alt={included ? 'Screenshot of the window, included' : 'Screenshot of the window, not included'} className={cn('max-h-[220px] max-w-full rounded-md object-contain', !included && 'opacity-40')} />
        </div>
      )}
    </SettingsSection>
  )
}

function ReportForm({ code, screenshot }: { code: ErrorCode | null; screenshot: Uint8Array | null }) {
  const app = useApp()
  const [includesScreenshot, setIncludesScreenshot] = useState(false)
  const [about, setAbout] = useState<DesktopAbout | null>(null)
  const [whatHappened, setWhatHappened] = useState('')
  const [version, setVersion] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [copiedForIssue, setCopiedForIssue] = useState(false)
  useEffect(() => {
    let live = true
    void reportedHermesVersion(app).then((read) => live && setVersion(read))
    void desktop?.about?.().then((read) => live && setAbout(read), () => undefined)
    return () => {
      live = false
    }
  }, [app])
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(timer)
  }, [copied])
  // Read once on opening (and when the version comes): the trace moves on while you write.
  const report = useMemo(() => problemReport(app, code, { version, about }), [app, code, version, about])
  const text = reportText(report, whatHappened)

  const copy = (value: string) => navigator.clipboard?.writeText(value)
  const share = () => {
    const files = [{ name: textName, data: new TextEncoder().encode(text) }]
    if (screenshot && includesScreenshot) files.push({ name: pictureName, data: screenshot as Uint8Array<ArrayBuffer> })
    desktop?.files?.shareAll?.(files)
  }
  const openIssue = () => {
    const issue = reportIssue(report, whatHappened)
    if (!issue.carriesReport) void copy(text)
    setCopiedForIssue(!issue.carriesReport)
    window.open(issue.url, '_blank', 'noopener,noreferrer')
  }

  return (
    <div className="flex flex-col gap-5">
      <SettingsSection title="What happened" footer="What you did and what you expected. It goes as you wrote it.">
        <Textarea
          aria-label="What happened"
          value={whatHappened}
          onChange={(event) => setWhatHappened(event.target.value)}
          className="min-h-24 resize-y border-none bg-transparent shadow-none focus-visible:ring-0"
        />
      </SettingsSection>

      {screenshot && <Screenshot data={screenshot} included={includesScreenshot} onChange={setIncludesScreenshot} />}

      <SettingsSection title="What’s included" footer={screenshot ? 'That’s all of it, besides your words and the screenshot.' : 'That’s all of it, besides your words.'}>
        {reportSections(report).map((section) => (
          <div key={section.title} className="flex flex-col gap-1 px-3.5 py-2.5 text-[13px]">
            <h4 className="font-medium text-ink">{section.title}</h4>
            {section.isEvents ? (
              <pre className="max-h-48 overflow-auto rounded-md bg-code-fill p-2 font-mono text-[11.5px] leading-snug whitespace-pre text-code-ink">{section.lines.join('\n')}</pre>
            ) : (
              section.lines.map((line, index) => (
                <p key={index} className="text-secondary-ink select-text [overflow-wrap:anywhere]">
                  {line}
                </p>
              ))
            )}
          </div>
        ))}
      </SettingsSection>

      <SettingsSection title="What’s left out">
        {(
          [
            [FileText, 'Your messages, and the names of Bots, chats and files'],
            [Network, 'Your gateway’s address. Only its kind is sent.'],
            [KeyRound, 'Sign-in tokens, and IDs of chats, replies and devices']
          ] as const
        ).map(([Icon, words]) => (
          <p key={words} className="flex items-center gap-3 px-3.5 py-2.5 text-[13px] text-ink">
            <Icon aria-hidden="true" className="size-4 shrink-0 text-secondary-ink" />
            {words}
          </p>
        ))}
      </SettingsSection>

      <SettingsSection
        title="Send it yourself"
        footer={
          <span className="flex flex-col gap-1.5">
            {copiedForIssue && (
              <span role="status" className="text-ink">
                Too long for a link, so it’s copied. Paste it into the issue.
              </span>
            )}
            <span>
              Nothing leaves {isDesktop ? 'this Mac' : 'this page'} until you choose here. A GitHub issue puts the report in its link, so GitHub and your browser history get it before you submit, and anyone can read it after. Usual Bot
              isn’t made by Nous Research: report Hermes’s own problems to Hermes.
            </span>
          </span>
        }
      >
        <div className="flex flex-wrap gap-2 px-3.5 py-2.5">
          {desktop?.files?.shareAll && (
            <Button type="button" variant="outline" size="sm" onClick={share}>
              Share
            </Button>
          )}
          <Button type="button" variant="outline" size="sm" onClick={() => save(new Blob([text], { type: 'text/plain;charset=utf-8' }), textName)}>
            Save Report
          </Button>
          {screenshot && includesScreenshot && (
            <Button type="button" variant="outline" size="sm" onClick={() => save(new Blob([screenshot as BlobPart], { type: 'image/png' }), pictureName)}>
              Save Screenshot
            </Button>
          )}
          <Button type="button" variant="outline" size="sm" onClick={() => void copy(text)?.then(() => setCopied(true), () => undefined)}>
            {copied ? 'Copied' : 'Copy Report'}
          </Button>
          <Button type="button" variant="outline" size="sm" aria-description={`Opens a new issue ${newTab}, filled in, for you to read and submit`} onClick={openIssue}>
            Open a GitHub Issue
          </Button>
        </div>
      </SettingsSection>
    </div>
  )
}
