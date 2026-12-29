/**
 * Settings › Bots: each Bot, opening its profile (where its own settings are), the ones you've hidden,
 * ways to add one, and Ask Hermes.
 */
import { useState } from 'react'
import { ActivityIndicator } from 'react-native'
import { askHermes } from '@/features/askHermes/askHermes'
import { bringOverRequests } from '@/features/bringOver/BringOverFlow'
import { describeError } from '@/gateway/errors'
import { showBot } from '@/model/bots/editing'
import { type Contact, rosterOrder } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { mainBot } from '@/model/mainBot'
import { useModel } from '@/model/observable'
import { useActiveGateway } from '@/model/react'
import { watch } from '@/model/watch/watch'
import { openNewBot } from '../bots/NewBot'
import { BotAvatar } from '../kit/Avatar'
import { RowButton } from '../kit/more'
import type { Page } from '../kit/pages'
import { Foot, Group, Note, PageScroll, Row } from '../kit/rows'
import { openProfile } from '../profile/BotProfile'

export const botsPage: Page = { title: 'Bots', name: 'bots', render: () => <BotsPage /> }

function BotsPage() {
  const gateway = useActiveGateway()
  useModel(gateway)
  if (!gateway) return <PageScroll />
  const main = mainBot(gateway)
  const bots = gateway.contacts.filter((contact) => contact.kind === 'agent').sort(rosterOrder)
  return (
    <PageScroll key={gateway.id}>
      <Group title="Your Bots" footer="A Bot’s model, skills, voice and notifications are in its profile.">
        {bots.length === 0 && <Note>No Bots yet.</Note>}
        {bots.map((bot) => (
          <Row key={bot.id} label={bot.name} leading={<BotAvatar contact={bot} size={30} />} value={bot.id === main?.id ? 'Main' : undefined} opens onPress={() => openProfile(gateway, bot.id)} />
        ))}
      </Group>
      <HiddenBots gateway={gateway} />
      <Group title="Add a Bot" footer="Your main Bot brings others over with Hermes’s importer.">
        <Row label="New Bot" symbol="person.badge.plus" onPress={() => openNewBot(gateway)} />
        <Row label="Bring Over Another Bot" symbol="square.and.arrow.down" onPress={() => bringOverRequests.open()} hint="Brings Bots over from Grok Bot, OpenClaw and others" />
      </Group>
      <Group title="Ask Hermes" footer="Your main Bot sets up what Usual Bot has no screen for.">
        <Row label="Ask Hermes" symbol="text.bubble" onPress={() => askHermes()} />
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
          <Foot>Hidden Bots keep working but don’t notify you. To hide one, touch and hold it in Chats.</Foot>
        </>
      }
    >
      {bots.length === 0 && <Note>No hidden Bots.</Note>}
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

