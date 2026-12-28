/** Settings › Privacy › Help Improve Usual Bot: Share Anonymous Usage, and the page with all it sends. */
import { useState } from 'react'
import { featureWords, usageWords } from '@shared/usage'
import { type Page, usePages } from '../kit/pages'
import { Group, Note, PageScroll, Row, Toggle } from '../kit/rows'
import { usage } from '../usage'

export function ShareUsage() {
  const { push } = usePages()
  const [isOn, setOn] = useState(usage.isOn)
  return (
    <Group title={usageWords.title} footer="Checking for updates tells our service which version you have, whether this is on or not. It keeps how many iPhones are on each version, and nothing about yours.">
      <Toggle
        label={usageWords.label}
        detail={usageWords.note}
        isOn={isOn}
        onChange={(on) => {
          usage.turn(on)
          setOn(on)
        }}
      />
      <Row label={usageWords.shared} opens onPress={() => push(sharedPage)} />
    </Group>
  )
}

const sharedPage: Page = {
  title: usageWords.shared,
  name: 'shared_usage',
  render: () => (
    <PageScroll>
      <Group title="Once a Day" footer={usageWords.goes}>
        <Note tone="ink">{usageWords.used}</Note>
      </Group>
      <Group title="Features" footer={usageWords.never}>
        {featureWords('iphone').map((words) => (
          <Row key={words} label={words} />
        ))}
      </Group>
    </PageScroll>
  )
}
