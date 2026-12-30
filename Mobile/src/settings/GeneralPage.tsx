/** Settings › General: the view, how the app looks and what chats show. */
import { useState } from 'react'
import { ActivityIndicator, StyleSheet, View } from 'react-native'
import { betaWords } from '@/features/settings/betaWords'
import { useChatPreferences } from '@/features/settings/chatPreferences'
import { describeError } from '@/gateway/errors'
import { showBot } from '@/model/bots/editing'
import { type Contact, rosterOrder } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useActiveGateway } from '@/model/react'
import { watch } from '@/model/watch/watch'
import { getsBetas, setGetsBetas } from '../betas'
import { Text } from '../chat/Words'
import { BotAvatar } from '../kit/Avatar'
import { RowButton } from '../kit/more'
import { Foot, Group, Note, PageScroll, Picker, Row, Toggle } from '../kit/rows'
import { appearance, type Look, setAppearance } from '../phone/appearance'
import { look as lookForUpdate } from '../updates'

export function GeneralPage() {
  const gateway = useActiveGateway()
  const preferences = useChatPreferences()
  const [look, setLook] = useState<Look>(appearance)
  const [betas, setBetas] = useState(getsBetas)
  return (
    <PageScroll>
      <Group title="Appearance">
        <Picker
          label="Theme"
          value={look}
          options={[
            { value: 'system', label: 'Follow System' },
            { value: 'light', label: 'Light' },
            { value: 'dark', label: 'Dark' }
          ]}
          onChange={(next) => {
            watch('look.chosen', { look: next })
            setAppearance(next)
            setLook(next)
          }}
        />
        <View style={styles.preview}>
          <Text text={'Here’s a reply with **bold text**, a [link](https://github.com/usual-labs/usual-bot), and `code`.'} />
        </View>
      </Group>
      <Group title="Chat">
        <Toggle label="Show posts from X" detail="A link to a post on X shows the post. This iPhone asks X for it, so X sees your address." isOn={preferences.showsXPosts} onChange={(isOn) => preferences.set('showsXPosts', isOn)} />
      </Group>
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

const styles = StyleSheet.create({ preview: { paddingHorizontal: 16, paddingVertical: 12 } })
