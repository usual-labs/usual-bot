/** Settings › Licenses and Credits: what the app is made of, each part with its license to read. */
import type { LicenceList } from '@shared/licences'
import { StyleSheet, Text } from 'react-native'
import { creditsLine, licenceTextOf, noTextLine } from '@/features/settings/Licences'
import { type Page, usePages } from '../kit/pages'
import { Group, LinkRow, PageScroll, Row } from '../kit/rows'
import { useTheme } from '../theme'

export const licencesPage: Page = { title: 'Licenses and Credits', name: 'licences', render: () => <LicencesPage /> }

/** Made by scripts/licences.mjs. Read when somebody opens the page, not as the app starts. */
const theList = () => require('./licences.json') as LicenceList

function LicencesPage() {
  const { push } = usePages()
  const list = theList()
  return (
    <PageScroll>
      <Group footer={creditsLine}>
        <LinkRow label="Usual Bot’s License" symbol="doc.text" href="https://github.com/usual-labs/usual-bot/blob/main/LICENSE" />
      </Group>
      <Group title="Built with">
        {list.parts.map(({ name, licence, texts }) => (
          <Row key={name} label={name} value={licence} opens onPress={() => push({ title: name, name: 'licence', render: () => <LicencePage words={texts.length > 0 ? licenceTextOf(list, texts) : noTextLine(name, licence)} /> })} />
        ))}
      </Group>
    </PageScroll>
  )
}

function LicencePage({ words }: { words: string }) {
  const theme = useTheme()
  return (
    <PageScroll>
      <Text selectable style={[styles.words, { color: theme.ink }]}>
        {words}
      </Text>
    </PageScroll>
  )
}

const styles = StyleSheet.create({ words: { fontSize: 13, lineHeight: 18, paddingHorizontal: 20 } })
