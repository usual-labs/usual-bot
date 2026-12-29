/** Settings › General: how the app looks, what chats show, the Bots you've hidden and how a Bot's browser is sent here. */
import { useState } from 'react'
import { ActivityIndicator, StyleSheet, View } from 'react-native'
import { useChatPreferences } from '@/features/settings/chatPreferences'
import { describeError } from '@/gateway/errors'
import { showBot } from '@/model/bots/editing'
import { type Contact, rosterOrder } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { useActiveGateway } from '@/model/react'
import { type BrowserPicture, saveBrowserPicture, savedBrowserPicture } from '@/model/screen/botBrowser'
import { watch } from '@/model/watch/watch'
import { chatText, textSteps } from '../chat/size'
import { Text } from '../chat/Words'
import { BotAvatar } from '../kit/Avatar'
import { RowButton } from '../kit/more'
import { usePages } from '../kit/pages'
import { Foot, Group, Note, PageScroll, Picker, Row, Toggle } from '../kit/rows'
import { appearance, type Look, setAppearance } from '../phone/appearance'
import { diagnosticsPage } from './DiagnosticsPage'
import { storagePage } from './StoragePage'
import { viewRows } from './viewChoice'

export function GeneralPage() {
  const gateway = useActiveGateway()
  const preferences = useChatPreferences()
  const { push } = usePages()
  const [look, setLook] = useState<Look>(appearance)
  const [picture, setPicture] = useState(savedBrowserPicture)
  const keep = (next: BrowserPicture) => {
    saveBrowserPicture(next)
    setPicture(next)
  }
  return (
    <PageScroll>
      <Group title="View">{viewRows()}</Group>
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
        <Picker label="Chat text size" value={String(useModel(chatText).step)} options={textSteps.map(({ step, label }) => ({ value: String(step), label }))} onChange={(step) => chatText.choose(Number(step))} />
        <View style={styles.preview}>
          <Text text={'Here’s a reply with **bold text**, a [link](https://github.com/usual-labs/usual-bot), and `code`.'} />
        </View>
      </Group>
      <Group title="Chat">
        <Toggle label="Show routine results in full" detail="Otherwise each is one line you tap to read." isOn={preferences.showsRoutineResults} onChange={(isOn) => preferences.set('showsRoutineResults', isOn)} />
        <Toggle label="Show posts from X" detail="A link to a post on X shows the post. This iPhone asks X for it, so X sees your address." isOn={preferences.showsXPosts} onChange={(isOn) => preferences.set('showsXPosts', isOn)} />
      </Group>
      {gateway && <HiddenBots key={gateway.id} gateway={gateway} />}
      <Group title="Watching a Bot’s Browser" footer="Best is several times bigger than Standard. 2× is sharper and uses about four times the data.">
        <Picker
          label="Picture quality"
          value={picture.quality}
          options={[
            { value: 'dataSaver', label: 'Data Saver' },
            { value: 'standard', label: 'Standard' },
            { value: 'best', label: 'Best' }
          ]}
          onChange={(quality) => keep({ ...picture, quality })}
        />
        <Picker
          label="Pixel density"
          value={picture.density === 2 ? '2' : '1'}
          options={[
            { value: '1', label: '1×' },
            { value: '2', label: '2×' }
          ]}
          onChange={(density) => keep({ ...picture, density: density === '2' ? 2 : 1 })}
        />
      </Group>
      <Group>
        <Row label="Storage" symbol="internaldrive" opens onPress={() => push(storagePage)} />
        <Row label="Diagnostics" symbol="stethoscope" opens onPress={() => push(diagnosticsPage)} />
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
