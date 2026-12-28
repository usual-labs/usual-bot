/**
 * The version, the guide, the source, licences and credits, and that Usual Bot is independent. The licences
 * include Hermes's client, which the app carries (Web/vendor/hermes, MIT).
 */
import type { AppInfo } from '@shared/api'
import { useState } from 'react'
import hermesLicense from '@vendor/hermes/LICENSE?raw'
import hermesSource from '@vendor/hermes/SOURCE.md?raw'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { ReportProblemButton } from '@/features/report/ErrorCodeLine'
import { SettingsLink, SettingsNote, SettingsSection, SettingsValue } from '@/features/settings/parts'
import { macUpdate } from '@/lib/macUpdate'
import { useModel } from '@/model/observable'
import { useApp } from '@/model/react'

const repository = 'https://github.com/usual-labs/usual-bot'
export const userGuideURL = `${repository}/blob/main/docs/guides/user-guide.md`

/** The words that say Usual Bot is its own project. */
export const independenceLine = 'Usual Bot isn’t affiliated with Nous Research.'

/** What looking for a newer version tells our service (`Desktop/src/updates.ts`). */
const countedLine = 'Checking for updates tells our service which version this is. It keeps only how many Macs are on each.'

/** The version only: its build is in a problem report. */
export function versionText(build: AppInfo['build']): string {
  return build.build > 0 ? build.version : `${build.version} (built locally)`
}

export function AboutSection() {
  const app = useApp()
  const [licences, setLicences] = useState(false)
  const { looks } = useModel(macUpdate)
  const build = app.info.build

  return (
    <SettingsSection title="About Usual Bot" footer={looks ? `${independenceLine} ${countedLine}` : independenceLine}>
      <SettingsValue label="Version">{versionText(build)}</SettingsValue>
      {build.commit && build.commit !== 'local' && <SettingsValue label="Commit">{build.commit.slice(0, 12)}</SettingsValue>}
      <SettingsLink href={userGuideURL}>User Guide</SettingsLink>
      <SettingsLink href={repository}>Source Code</SettingsLink>
      <ReportProblemButton />
      <button type="button" onClick={() => setLicences(true)} className="flex min-h-11 cursor-pointer items-center px-3.5 py-2 text-left text-[14px] text-ink outline-none hover:bg-selection focus-visible:bg-selection">
        Licenses and Credits
      </button>
      <LicencesDialog open={licences} onOpenChange={setLicences} />
    </SettingsSection>
  )
}

/** The open-source parts the page is built from, and their licences (from each package's own). */
const parts: Array<[string, string]> = [
  ['React and React DOM', 'MIT'],
  ['React Router', 'MIT'],
  ['Radix UI and shadcn/ui', 'MIT'],
  ['Tailwind CSS, tailwind-merge, clsx', 'MIT'],
  ['class-variance-authority', 'Apache-2.0'],
  ['Lucide icons', 'ISC'],
  ['cmdk', 'MIT'],
  ['Sonner', 'MIT'],
  ['Streamdown and its math plugin', 'Apache-2.0'],
  ['Shiki', 'MIT'],
  ['KaTeX', 'MIT'],
  ['dnd kit', 'MIT'],
  ['xterm.js', 'MIT'],
  ['noVNC', 'MPL-2.0'],
  ['idb', 'ISC'],
  ['Hono and ws (the server)', 'MIT']
]

function LicencesDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const tag = /Tag: `([^`]+)`/.exec(hermesSource)?.[1]
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[min(640px,calc(100%-32px))] overflow-y-auto bg-floating shadow-float sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Licenses and Credits</DialogTitle>
          <DialogDescription>
            Usual Bot is open source under the{' '}
            <a className="underline" href={`${repository}/blob/main/LICENSE`} target="_blank" rel="noreferrer">
              Apache License 2.0
            </a>
            . {independenceLine} Hermes and Hermes Agent are names of Nous Research.
          </DialogDescription>
        </DialogHeader>
        <section aria-label="Hermes’s client" className="flex flex-col gap-2 text-[13px]">
          <h3 className="font-semibold text-ink">Hermes Agent’s TypeScript client{tag ? ` (${tag})` : ''}</h3>
          <p className="text-secondary-ink">Usual Bot talks to your gateway with code copied unchanged from Hermes Agent, under this license:</p>
          <pre className="rounded-lg bg-code-fill p-3 font-mono text-[11.5px] leading-snug whitespace-pre-wrap text-code-ink">{hermesLicense.trim()}</pre>
        </section>
        <section aria-label="Open-source parts" className="flex flex-col gap-2 text-[13px]">
          <h3 className="font-semibold text-ink">Built with</h3>
          <ul className="flex flex-col divide-y divide-border rounded-lg border border-border">
            {parts.map(([name, licence]) => (
              <li key={name} className="flex items-center justify-between gap-3 px-3 py-1.5">
                <span className="text-ink">{name}</span>
                <span className="text-secondary-ink">{licence}</span>
              </li>
            ))}
          </ul>
          <SettingsNote>Each one’s full license comes with its package, which Web/package.json in the source code lists.</SettingsNote>
        </section>
      </DialogContent>
    </Dialog>
  )
}
