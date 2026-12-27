/** Settings › General › Diagnostics: what the app keeps about its own crashes. The trial's log is on its own screen. */
import { useModel } from '@/model/observable'
import { confirm } from '../kit/dialogs'
import type { Page } from '../kit/pages'
import { Group, PageScroll, Row, Toggle } from '../kit/rows'
import { shareCrashReport } from '../list/CrashCard'
import { crashReports } from '../outside/crashReports'

export const diagnosticsPage: Page = { title: 'Diagnostics', name: 'diagnostics', render: () => <DiagnosticsPage /> }

const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' })
const time = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' })

function DiagnosticsPage() {
  const { keeps, kept } = useModel(crashReports)
  const remove = async () => {
    if (await confirm({ title: 'Delete Crash Reports?', message: 'This can’t be undone.', action: 'Delete', destructive: true })) crashReports.deleteAll()
  }
  return (
    <PageScroll>
      <Group footer="Kept for 30 days, 5 at most. Nothing leaves this iPhone unless you share it.">
        <Toggle label="Keep crash reports" detail="Saves a report on this iPhone when the app quits unexpectedly. Never messages, names or keys." isOn={keeps} onChange={(on) => crashReports.setKeeps(on)} />
        {kept.map((report) => (
          <Row key={report.id} label={`Crash on ${day.format(report.at)} at ${time.format(report.at)}`} value="Share" onPress={() => void shareCrashReport(report)} />
        ))}
        {kept.length > 0 && <Row label="Delete" symbol="trash" tone="danger" onPress={() => void remove()} />}
      </Group>
    </PageScroll>
  )
}
