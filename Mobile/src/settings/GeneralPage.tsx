/** Settings › General: how the app looks, what's the same on your other devices, the Bots you've hidden and betas. */
import { useState } from 'react'
import { ActivityIndicator } from 'react-native'
import { betaWords } from '@/features/settings/betaWords'
import { describeError } from '@/gateway/errors'
import { showBot } from '@/model/bots/editing'
import { type Contact, rosterOrder } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useActiveGateway } from '@/model/react'
import { watch } from '@/model/watch/watch'
import { getsBetas, setGetsBetas } from '../betas'
import { BotAvatar } from '../kit/Avatar'
import { RowButton } from '../kit/more'
import { Foot, Group, Note, PageScroll, Picker, Row, Toggle } from '../kit/rows'
import { setAppearance, useAppearance } from '../phone/appearance'
import { look as lookForUpdate } from '../updates'
import { SyncedRow } from './SyncedPage'

export function GeneralPage() {
  const gateway = useActiveGateway()
  const look = useAppearance()
  const [betas, setBetas] = useState(getsBetas)
  return (
    <PageScroll>
      <Group title="Appearance">
        <Picker
          label="Theme"
          sync="theme"
          value={look}
          options={[
            { value: 'system', label: 'Follow System' },
            { value: 'light', label: 'Light' },
            { value: 'dark', label: 'Dark' }
          ]}
          onChange={(next) => {
            watch('look.chosen', { look: next })
            setAppearance(next)
          }}
        />
      </Group>
      <SyncedRow />
      {gateway && <HiddenBots key={gateway.id} gateway={gateway} />}
      <Group title="Updates">
        <Toggle
          label={betaWords.label}
          detail={betaWords.detail}
          isOn={betas}
          onChange={(isOn) => {
            setGetsBetas(isOn)
            setBetas(isOn)
            void lookForUpdate()
          }}
        />
      </Group>
    </PageScroll>
  )
}

/** Shown even with none, so you can find where they go. */
function HiddenBots({ gateway }: { gateway: GatewayModel }) {
  const [showing, setShowing] = useState<ReadonlySet<string>>(new Set())
  const [problem, setProblem] = useState<string | null>(null)
  const bots = [...gateway.hiddenBots].sort(rosterOrder)
  const unavailable = gateway.botEditingUnavailable
  const show = async (bot: Contact) => {
    setShowing((now) => new Set([...now, bot.id]))
    setProblem(null)
    try {
      await showBot(gateway, bot)
      watch('bot.shown')
    } catch (error) {
      setProblem(`${bot.name} is still hidden. ${describeError(error)}`)
    } finally {
      setShowing((now) => new Set([...now].filter((id) => id !== bot.id)))
    }
  }
  return (
    <Group
      title="Hidden Bots"
      footer={
        <>
          {problem && <Foot tone="danger">{problem}</Foot>}
          {bots.length > 0 && unavailable && <Foot>{unavailable}</Foot>}
        </>
      }
    >
      {bots.length === 0 && <Note>None. Touch and hold a Bot in Chats to hide it.</Note>}
      {bots.map((bot) => (
        <Row
          key={bot.id}
          label={bot.name}
          leading={<BotAvatar contact={bot} size={30} />}
          trailing={showing.has(bot.id) ? <ActivityIndicator accessibilityLabel={`Showing ${bot.name}`} /> : <RowButton title="Show" label={`Show ${bot.name}`} disabled={unavailable !== null} onPress={() => void show(bot)} />}
        />
      ))}
    </Group>
  )
}
