/** The version, the guide, the source, licences and credits, and that Usual Bot is independent. */
import type { AppInfo } from '@shared/api'
import { useState } from 'react'
import { ReportProblemButton } from '@/features/report/ErrorCodeLine'
import { LicencesDialog } from '@/features/settings/Licences'
import { SettingsLink, SettingsSection, SettingsValue } from '@/features/settings/parts'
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
