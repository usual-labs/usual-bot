/** The first screen with no gateway kept: how are you starting? What you say decides what follows the sign-in (`firstRun.ts`). */
import { useIsFocused } from '@react-navigation/native'
import { useEffect } from 'react'
import { Linking, Share } from 'react-native'
import { firstRunLinks } from '@/features/connect/Welcome'
import { firstRun, type FirstRunPath } from '@/model/firstRun'
import { useApp } from '@/model/react'
import { watch } from '@/model/watch/watch'
import { Button } from '../Controls'
import { usePages } from '../kit/pages'
import { Group, PageScroll, Row } from '../kit/rows'
import { useAccepted } from './accepted'
import { type AddressReason, addressPage } from './FindHermes'
import { Buttons, Fine, Heading } from './parts'
import { ScanButton } from './scan'

export function Welcome({ onDemo }: { onDemo: () => void }) {
  const run = firstRun(useApp())
  const { push } = usePages()
  const isFocused = useIsFocused()
  // Back here, nothing is chosen.
  useEffect(() => {
    if (isFocused) run.choose(null)
  }, [run, isFocused])
  useAccepted(() => push(addressPage('hermes', onDemo)))
  const choose = (path: FirstRunPath) => () => {
    watch('welcome.chose', { path })
    if (path === 'new') push({ title: '', name: 'hermes_on_computer', render: () => <HermesOnComputer onDemo={onDemo} /> })
    else push(addressPage(path, onDemo))
    run.choose(path)
  }
  return (
    <PageScroll>
      <Heading title="Usual Bot" line="Your AI Bots, on iPhone and Mac." showsMark />
      <Group title="How are you starting?">
        <Row label="I use Hermes" detail="Connect to it" opens onPress={choose('hermes')} />
        <Row label="I’m moving from another bot" detail="OpenClaw, Grok Bot, OpenBot…" opens onPress={choose('moving')} />
        <Row label="I’m new to this" detail="Start from scratch" opens onPress={choose('new')} />
      </Group>
      <Buttons>
        <ScanButton />
        <Button title="Look at the Demo" onPress={onDemo} />
      </Buttons>
      <Fine />
    </PageScroll>
  )
}

const shareMacApp = () => {
  watch('welcome.mac_link')
  // Closing the share sheet isn't a failure.
  void Share.share({ url: firstRunLinks.macApp }).catch(() => undefined)
}

/** "I'm new to this": Hermes can't run here, so three honest ways to get one. */
function HermesOnComputer({ onDemo }: { onDemo: () => void }) {
  const { push } = usePages()
  const enter = (reason: AddressReason) => push(addressPage(reason, onDemo))
  useAccepted(() => enter('hermes'))
  return (
    <PageScroll>
      <Heading title="Hermes runs on a computer" line="Your Bots live there. This iPhone talks to them." />
      <Group>
        <Row label="I have a Mac" detail="Set it up there, then scan" opens onPress={shareMacApp} hint="Shares the link to Usual Bot for Mac" />
        <Row label="Hermes Cloud" detail="Paste its address from Nous Portal" opens onPress={() => enter('cloud')} />
        <Row
          label="Another computer"
          detail="Follow the guide"
          opens
          onPress={() => {
            enter('server')
            void Linking.openURL(firstRunLinks.hermesGuide)
          }}
        />
      </Group>
      <Buttons>
        <Button title="Send Me the Mac Link" prominent onPress={shareMacApp} />
        <ScanButton />
      </Buttons>
      <Fine />
    </PageScroll>
  )
}
