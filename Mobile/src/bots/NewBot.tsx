/** Makes a Bot: a name, a look and what it's for, or one from a backup. */
import * as DocumentPicker from 'expo-document-picker'
import { File } from 'expo-file-system'
import { useEffect, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { newBotNote } from '@/features/profile/NewBot'
import { restoredNote } from '@/features/profile/RestoreBot'
import { describeError } from '@/gateway/errors'
import { botBackups, restoreBot } from '@/model/bots/backups'
import { largestBackup, restoreNameProblem, suggestedBackupName } from '@/model/bots/botBackups'
import { createBot, longestBotName, type NewBot } from '@/model/bots/editing'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { botName, botNameProblem } from '@/model/roster/botName'
import { stopwatch, watch } from '@/model/watch/watch'
import { Button } from '../Controls'
import { BotAvatar } from '../kit/Avatar'
import { Form } from '../kit/Form'
import { Menu } from '../kit/Menu'
import { openSheet, usePages } from '../kit/pages'
import { Foot, Group, Note, Row, TextRow } from '../kit/rows'
import { openChat } from '../navigation'
import { pictureEntries } from './picture'

export function openNewBot(gateway: GatewayModel) {
  openSheet({ title: 'New Bot', name: 'new_bot', render: (close) => <NewBotPage gateway={gateway} close={close} /> })
}

/** Made, with something to say before it opens. */
interface Made {
  bot: NewBot
  name: string
  note: string
}

function NewBotPage({ gateway, close }: { gateway: GatewayModel; close: () => void }) {
  useModel(gateway)
  const pages = usePages()
  const [name, setName] = useState('')
  const [about, setAbout] = useState('')
  const [picture, setPicture] = useState<string | null>(null)
  const [isBusy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [made, setMade] = useState<Made | null>(null)
  const typed = botName(name)
  const reason = gateway.botEditingUnavailable
  // Once it's being made it's listed, so its own name would read as taken.
  const nameProblem = !isBusy && !made ? botNameProblem(typed, gateway.takenBotNames) : null
  const done = (bot: NewBot, called: string) => {
    close()
    openChat(bot.id, called)
  }
  const make = async () => {
    const ms = stopwatch()
    setBusy(true)
    setProblem(null)
    try {
      const bot = await createBot(gateway, typed, about.trim() || null, picture)
      watch('bot.made', { ms: ms(), picture: picture !== null, can_reply: bot.canReply })
      const note = newBotNote(bot, typed.title)
      if (note) setMade({ bot, name: typed.title, note })
      else return done(bot, typed.title)
    } catch (error) {
      setProblem(`The Bot wasn’t made. ${describeError(error)}`)
    }
    setBusy(false)
  }
  if (made) return <MadeNote made={made} done={() => done(made.bot, made.name)} />
  return (
    <Form action={{ title: 'Create', isEnabled: nameProblem === null && reason === null && name.trim().length <= longestBotName, run: () => void make() }} isBusy={isBusy} problem={problem}>
      <View style={styles.look}>
        <BotAvatar contact={{ id: typed.profile || 'new', kind: 'agent', activity: 'idle', details: undefined, tint: undefined }} size={96} picture={picture} showsStatus={false} />
        <View style={styles.buttons}>
          <Menu entries={pictureEntries(setPicture)} label={picture ? 'Change Picture' : 'Choose Picture'}>
            <Button title={picture ? 'Change Picture' : 'Choose Picture'} onPress={() => undefined} />
          </Menu>
          {picture && <Button title="Remove" onPress={() => setPicture(null)} />}
        </View>
      </View>
      <Group footer={name !== '' && nameProblem ? nameProblem : 'Without a picture it gets one of the app’s faces. It starts with Hermes’s own model, skills and tools.'}>
        <TextRow label="Name" isHidden value={name} onChangeText={setName} placeholder="Bot name" autoCapitalize="words" autoFocus />
        <TextRow label="What it’s for" isHidden value={about} onChangeText={setAbout} placeholder="What it’s for (optional)" autoCapitalize="sentences" autoCorrect multiline />
      </Group>
      {reason && <Foot>{reason}</Foot>}
      <Restore gateway={gateway} setProblem={setProblem} pick={(file) => pages.push({ title: 'Restore Bot', name: 'restore_bot', render: () => <RestorePage gateway={gateway} file={file} done={done} /> })} />
    </Form>
  )
}

function MadeNote({ made, done }: { made: Made; done: () => void }) {
  return (
    <Form action={{ title: 'Open Chat', isEnabled: true, run: done }}>
      <Group>
        <Note tone="ink">{made.note}</Note>
      </Group>
    </Form>
  )
}

interface Backup {
  uri: string
  name: string
}

function Restore({ gateway, pick, setProblem }: { gateway: GatewayModel; pick: (backup: Backup) => void; setProblem: (words: string | null) => void }) {
  const backups = useModel(botBackups(gateway))
  const isOnline = gateway.linkState.kind === 'online'
  useEffect(() => {
    if (isOnline) void backups.check()
  }, [backups, isOnline])
  if (!backups.support.canRestore) return null
  const choose = async () => {
    const file = (await DocumentPicker.getDocumentAsync({ type: ['application/gzip', 'application/x-gzip', 'application/x-tar', 'org.gnu.gnu-zip-archive'], copyToCacheDirectory: true })).assets?.[0]
    if (!file) return
    if ((file.size ?? 0) > largestBackup) return setProblem('That backup is over 100 MB, more than Hermes takes at once.')
    setProblem(null)
    pick({ uri: file.uri, name: file.name })
  }
  return (
    <Group footer="Makes a new Bot from a file saved with Back Up.">
      <Row label="Restore from a Backup…" symbol="arrow.counterclockwise" onPress={() => void choose()} />
    </Group>
  )
}

function RestorePage({ gateway, file, done }: { gateway: GatewayModel; file: Backup; done: (bot: NewBot, name: string) => void }) {
  const [name, setName] = useState(() => suggestedBackupName(file.name, gateway.takenBotNames))
  const [isBusy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [made, setMade] = useState<Made | null>(null)
  const reason = gateway.botEditingUnavailable
  const nameProblem = !isBusy ? restoreNameProblem(name, gateway.takenBotNames) : null
  const restore = async () => {
    setBusy(true)
    setProblem(null)
    try {
      const bot = await restoreBot(gateway, new File(file.uri) as unknown as Blob, name)
      watch('bot.restored', { can_reply: bot.canReply })
      // Always a word before its chat opens: a backup holds no keys.
      setMade({ bot, name: name.trim(), note: newBotNote(bot, name.trim()) ?? restoredNote(name.trim()) })
    } catch (error) {
      setProblem(`The Bot wasn’t restored. ${describeError(error)}`)
    }
    setBusy(false)
  }
  if (made) return <MadeNote made={made} done={() => done(made.bot, made.name)} />
  return (
    <Form action={{ title: 'Restore', isEnabled: nameProblem === null && reason === null && name.trim().length <= longestBotName, run: () => void restore() }} isBusy={isBusy} problem={problem}>
      <Group footer={name !== '' && nameProblem ? nameProblem : `“${file.name}” becomes a new Bot. No Bot that’s here changes.`}>
        <TextRow label="Name" isHidden value={name} onChangeText={setName} placeholder="Bot name" autoCapitalize="words" autoFocus />
      </Group>
      {reason && <Foot>{reason}</Foot>}
    </Form>
  )
}

const styles = StyleSheet.create({
  look: { alignItems: 'center', gap: 14, paddingTop: 8 },
  buttons: { flexDirection: 'row', gap: 10 }
})
