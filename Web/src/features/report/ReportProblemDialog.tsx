/**
 * Port of UsualUI/Report/ReportProblemView.swift: a short form that shows everything a report
 * sends, and sends nothing until you choose: Save (a download), Copy, or a GitHub issue opened in a
 * new tab for you to read and submit. There's no upload.
 *
 * The web has no screenshot (a page can't capture its window without asking for the screen) and
 * no Share sheet; Save is a download of the same text.
 */
import { FileText, KeyRound, Network } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { reportRequests } from '@/features/report/reportRequests'
import { SettingsSection } from '@/features/settings/parts'
import { useModel } from '@/model/observable'
import type { ErrorCode } from '@/model/report/errorCode'
import { problemReport, reportedHermesVersion, reportIssue, reportSections, reportText } from '@/model/report/problemReport'
import { useApp } from '@/model/react'
import { isDesktop, newTab } from '@/lib/desktop'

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
        {shown && <ReportForm code={shown.code} />}
      </DialogContent>
    </Dialog>
  )
}

function ReportForm({ code }: { code: ErrorCode | null }) {
  const app = useApp()
  const [whatHappened, setWhatHappened] = useState('')
  const [version, setVersion] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [copiedForIssue, setCopiedForIssue] = useState(false)
  useEffect(() => {
    let live = true
    void reportedHermesVersion(app).then((read) => live && setVersion(read))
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
  const report = useMemo(() => problemReport(app, code, { version }), [app, code, version])
  const text = reportText(report, whatHappened)

  const copy = (value: string) => navigator.clipboard?.writeText(value)
  const save = () => {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'Usual Bot problem report.txt'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  const openIssue = () => {
    const issue = reportIssue(report, whatHappened)
    if (!issue.carriesReport) void copy(text)
    setCopiedForIssue(!issue.carriesReport)
    window.open(issue.url, '_blank', 'noopener,noreferrer')
  }

  return (
    <div className="flex flex-col gap-5">
      <SettingsSection title="What happened" footer="What you did, and what you expected instead. This goes as you write it.">
        <Textarea
          aria-label="What happened"
          value={whatHappened}
          onChange={(event) => setWhatHappened(event.target.value)}
          className="min-h-24 resize-y border-none bg-transparent shadow-none focus-visible:ring-0"
        />
      </SettingsSection>

      <SettingsSection title="What’s included" footer="This is all of it, besides your words.">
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
            [FileText, 'Messages, Bot and chat names, and file names'],
            [Network, 'Your gateway’s address: only what kind of address it is'],
            [KeyRound, 'Sign-in tokens, and anything that identifies a chat, a reply or a device']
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
                The report was too long for a link, so it’s copied: paste it into the issue.
              </span>
            )}
            <span>
              Nothing leaves {isDesktop ? 'this Mac' : 'this page'} until you choose here. Opening a GitHub issue puts the report in the link, so GitHub gets it and your browser’s history keeps it even before you submit,
              and once submitted anyone can read it. Usual Bot is an independent app, not made by Nous Research, so report Hermes’s own problems to Hermes.
            </span>
          </span>
        }
      >
        <div className="flex flex-wrap gap-2 px-3.5 py-2.5">
          <Button type="button" variant="outline" size="sm" onClick={save}>
            Save Report…
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => void copy(text)?.then(() => setCopied(true), () => undefined)}>
            {copied ? 'Copied' : 'Copy Report'}
          </Button>
          <Button type="button" variant="outline" size="sm" aria-description={`Opens a new issue ${newTab}, filled in, for you to read and submit`} onClick={openIssue}>
            Open a GitHub Issue…
          </Button>
        </div>
      </SettingsSection>
    </div>
  )
}
