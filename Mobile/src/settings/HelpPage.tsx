/** Settings › Help & About: the version, the guide and licences, and what this iPhone keeps. An update waiting is on the list itself. */
import { independenceLine, userGuideURL, versionText } from '@/features/settings/About'
import { reportProblem } from '@/features/report/reportRequests'
import { useApp } from '@/model/react'
import { type Page, usePages } from '../kit/pages'
import { Group, LinkRow, PageScroll, Row } from '../kit/rows'
import { diagnosticsPage } from './DiagnosticsPage'
import { licencesPage } from './LicencesPage'
import { storagePage } from './StoragePage'

const repository = 'https://github.com/usual-labs/usual-bot'

export const helpPage: Page = { title: 'Help & About', name: 'help', render: () => <HelpPage /> }

function HelpPage() {
  const app = useApp()
  const { push } = usePages()
  return (
    <PageScroll>
      <Group title="About Usual Bot" footer={independenceLine}>
        <Row label="Version" value={versionText(app.info.build)} />
        <LinkRow label="User Guide" symbol="book" href={userGuideURL} />
        <LinkRow label="Source Code" symbol="chevron.left.forwardslash.chevron.right" href={repository} />
        <Row label="Licenses and Credits" symbol="doc.text" opens onPress={() => push(licencesPage)} />
        <Row label="Report a Problem" symbol="exclamationmark.bubble" onPress={() => reportProblem()} hint="Shows everything a report would include, for you to read before sending" />
      </Group>
      <Group>
        <Row label="Storage" symbol="internaldrive" opens onPress={() => push(storagePage)} />
        <Row label="Diagnostics" symbol="stethoscope" opens onPress={() => push(diagnosticsPage)} />
      </Group>
    </PageScroll>
  )
}
